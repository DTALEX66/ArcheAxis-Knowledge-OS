import {open,readState,StateChanged,commit,collect,same,uuid,text,raw,cues,prepare,receiveLocal,sha,bytes,ensure,deliveryState,moveUnsentDraft,resendMissingCapture,reconciliationRequest,
  resourceDefaults,resourceIdentity,resourcePage,resourceShelf,resourceTime,localResources} from './exchange.js'
const assets=globalThis.AAOS_BUNDLE
const asset=key=>assets?.[key]||'/'+key
const $=q=>document.querySelector(q)
const main=$('main')
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const icons={
 list:'M3 5H5M9 5H21M3 12H5M9 12H21M3 19H5M9 19H21',
 close:'M5 5L19 19M19 5L5 19',
 filter:'M3 6H21M6 12H18M9 18H15',
 star:'M12 3L15 9L22 10L17 15L18 22L12 19L6 22L7 15L2 10L9 9Z',
 link:'M9 15L15 9M9 8L13 4A5 5 0 0 1 20 11L16 15M8 9L4 13A5 5 0 0 0 11 20L15 16',
 note:'M4 3H20V16L15 21H4ZM14 21V15H20M8 8H16M8 12H14',
 subtitle:'M2 5H22V19H2ZM6 10H9M13 10H18M6 14H12M16 14H18',
 home:'M3 10L12 3L21 10V20H15V14H9V20H3Z',
 book:'M12 6Q7 3 2 5V19Q7 17 12 20Q17 17 22 19V5Q17 3 12 6V20',
 add:'M5 12H19M12 5V19',
 tray:'M3 14L6 4H18L21 14V20H3ZM3 14H8L10 16H14L16 14H21',
 search:'M16 16L21 21M18 10.5A7.5 7.5 0 1 1 3 10.5A7.5 7.5 0 1 1 18 10.5',
 pc:'M3 4H21V17H3ZM12 17V21M8 21H16',
 arrow:'M4 12H20M14 6L20 12L14 18',
 back:'M20 12H4M10 6L4 12L10 18',
 mark:'M6 4H18V21L12 17L6 21Z',
 more:'M10 6L16 12L10 18', file:'M5 3H14L19 8V21H5ZM14 3V9H19M9 13H15M9 17H13',
 send:'M12 16V3M6 9L12 3L18 9M4 15V21H20V15'
}
/*
 * Palette and LayoutGrid from lucide-react 1.61.0 (desktop 通用与外观 and 我的资源).
 * ISC License, Copyright (c) 2026 Lucide Icons and Contributors.
 * Permission to use, copy, modify, and/or distribute this software for any
 * purpose with or without fee is hereby granted, provided that the above
 * copyright notice and this permission notice appear in all copies.
 * THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
 * WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
 * MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
 * ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
 * WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
 * ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
 * OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
 */
const appearanceGlyph='<path d="M12 22a1 1 0 0 1 0-20 10 9 0 0 1 10 9 5 5 0 0 1-5 5h-2.25a1.75 1.75 0 0 0-1.4 2.8l.3.4a1.75 1.75 0 0 1-1.4 2.8z"/><circle cx="13.5" cy="6.5" r=".5" fill="currentColor"/><circle cx="17.5" cy="10.5" r=".5" fill="currentColor"/><circle cx="6.5" cy="12.5" r=".5" fill="currentColor"/><circle cx="8.5" cy="7.5" r=".5" fill="currentColor"/>'
const resourcesGlyph=[[3,3],[14,3],[14,14],[3,14]].map(([x,y])=>'<rect width="7" height="7" x="'+x+'" y="'+y+'" rx="1"/>').join('')
const icon=k=>'<svg viewBox="0 0 24 24" aria-hidden="true">'+(k==='palette'?appearanceGlyph:k==='resources'?resourcesGlyph:'<path d="'+icons[k]+'"/>')+'</svg>'
const btn=(a,t,cl='',attrs='')=>'<button type="button" data-a="'+a+'" class="'+cl+'" '+attrs+'>'+t+'</button>'
const ib=(a,k,title)=>btn(a,icon(k),'ib','aria-label="'+title+'"')
const arrow=icon('more')
const label=i=>({pdf:'PDF',srt:'字幕',note:'笔记',link:'链接'}[i.kind])
const art=i=>({pdf:'arch',srt:'wave',note:'leaf',link:'city'}[i.kind])
const title=i=>i.kind==='link'?text(i):i.kind==='note'?text(i).slice(0,42):i.name.replace(/\.[^.]+$/,'')
// The recent card is an offline opening action, not an external link.
function recentCardTitle(i){
  const full=title(i)
  if(i.kind!=='link')return '<strong>'+esc(full)+'</strong>'
  let host=full,path=''
  try{const url=new URL(full);host=url.host||full;path=url.pathname+url.search+url.hash}catch{}
  return '<strong class="card-link-title" title="'+esc(full)+'"><span>'+esc(host)+'</span>'+(path&&path!=='/'?'<span>'+esc(path)+'</span>':'')+'</strong>'
}
const clock=ms=>[Math.floor(ms/3600000),Math.floor(ms/60000)%60,Math.floor(ms/1000)%60].map(x=>String(x).padStart(2,'0')).join(':')+'.'+String(ms%1000).padStart(3,'0')
const at=l=>l.type==='time'?'第 '+(l.cue_index+1)+' 条字幕 · '+clock(l.start_ms):l.path?'第 '+l.path[0].slice(5)+' 页 · 行 '+l.path[1].slice(5):'第 '+l.page+' 页'
let state,page='home',reader,toastTimer,busy=false,back='home',renderId=0,searchQuery='',secondaryHistory=[]
// This single real form and the user's selected File objects are kept only
// in the current document session. Nothing is written until capture commits.
let captureForm=null,captureFiles=[],unloadGuard=false,readerOrigin=null
function warnDraftUnload(event){event.preventDefault();event.returnValue=''}
function annotationDirty(){
  const field=page==='reader'&&$('#annotation')
  return !!field&&field.value!==reader.note
}
function captureDraftChanged(){
  const dirty=!!captureForm&&!!(captureFiles.length||captureForm.querySelector('#url').value||captureForm.querySelector('#note').value)
  const warn=dirty||annotationDirty()
  if(warn!==unloadGuard){
    window[warn?'addEventListener':'removeEventListener']('beforeunload',warnDraftUnload)
    unloadGuard=warn
  }
  if(captureForm){
    captureForm.querySelector('#capture-selection').hidden=!captureFiles.length
    captureForm.querySelector('#chosen').textContent=captureFiles.map(f=>f.name).join(' · ')
    captureForm.querySelector('#capture-draft-status').hidden=!dirty
  }
  const entry=$('nav [data-a="collect"]')
  if(dirty)entry?.setAttribute('aria-label','收集，有未保存草稿')
  else entry?.removeAttribute('aria-label')
}
function restoreCaptureForm(){
  const fresh=$('#capture')
  if(captureForm){
    // Only the queue count is derived from current persisted state.
    captureForm.querySelector('[data-a="queue"]').replaceWith(fresh.querySelector('[data-a="queue"]'))
    fresh.replaceWith(captureForm)
  }else captureForm=fresh
}

function toast(msg){
  clearTimeout(toastTimer);$('#toast').textContent=msg
  toastTimer=setTimeout(()=>$('#toast').textContent='',4800)
}
const actionError=e=>e instanceof SyntaxError||e instanceof TypeError?'文件或内容无效，请核对格式。原有记录已保留。':e.message
async function save(fn){
  const next=structuredClone(state)
  const value=await fn(next)
  state=await commit(next)
  return value
}
const opBy=(id,s=state)=>s.ops.find(o=>o.id===id)
const rows=()=>state.ops.flatMap(o=>o.items.map((i,k)=>({o,i,k})))
const waiting=()=>state.ops.filter(o=>!o.progress&&deliveryState(state.target,o)==='pending').length
const versions=(o,k)=>o.copies.filter(c=>c.item===k).sort((a,b)=>b.version-a.version)
const ver=v=>v?'V'+v:'手机原件'
const stale=o=>o.target&&!same(state.target,o.target)
const status=o=>{
  const status=deliveryState(state.target,o)
  if(status==='reconciled_present')return '当前收件箱已确认存在'
  if(status==='reconciled_absent')return '当前收件箱未找到原交接'
  if(status==='historical')return '历史已送达 · 当前无法确认'
  if(status==='unconfirmed')return '旧包等待核对 · 当前无法确认'
  if(status==='retired_draft')return '交接已失效 · 草稿保留'
  if(o.progress)return o.choice?'示例已确认续点':o.ack?'示例续点待选择':o.digest?'示例包已生成':'保存在手机'
  return o.sources?'正式入库':o.ack?'桌面收件箱已收到':o.digest?'待发 · 等待回执':'手机已保存 · 待发'
}
const location=m=>at(m.locator)+' · '+ver(m.v)
const readAction=(o,k,v=versions(o,k)[0]?.version||0)=>'read:'+o.id+':'+k+':'+v
function row({o,i,k}){
  const copy=versions(o,k)[0]
  return btn(readAction(o,k),`<img alt="" src="${asset(art(i)+'.webp')}"><span><strong>${esc(title(i))}</strong><small>${label(i)} · ${copy?'V'+copy.version+' · 可在手机继续':status(o)}</small></span>${arrow}`,'row')
}
function heading(t,extra=''){return '<div class="between"><h2>'+t+'</h2>'+extra+'</div>'}
function device(){
  return btn('device',icon('pc')+(state.target?'文件交接':'仅本机')+arrow,'pill')
}
function markState(m){
  const o=m&&opBy(m.id),i=o?.items[m.k]
  if(!i?.content_base64||i.sha256!==m.sha)return '上次阅读的原件不可用，请重新取得同一原件。'
  if(!m.v)return ''
  const copy=versions(o,m.k).find(c=>c.version===m.v)
  if(!copy)return '缺少上次阅读的固定版本，请导入同一版的阅读副本。'
  const pin=copy.pins[m.cursor]
  return pin&&pin.place.anchor_id===m.anchor&&JSON.stringify(pin.locator)===JSON.stringify(m.locator)?'':'上次阅读的位置已不可定位，请核对同一版。'
}
function home(){
  const m=state.mark,o=m&&opBy(m.id),i=o?.items[m.k]
  const issue=m&&markState(m),valid=m&&!issue
  const all=rows(),has=all.length,recent=all.filter(x=>x.o.seen?.[x.k])
  const now=new Date(),hour=now.getHours(),greeting=hour<6?'凌晨好':hour<12?'上午好':hour<18?'下午好':'晚上好'
  const today=new Intl.DateTimeFormat('zh-CN',{month:'long',day:'numeric',weekday:'long'}).format(now)
  const recentCards=has?'<div class="cards">'+(recent.length?recent:all).sort((a,b)=>(b.o.seen?.[b.k]||0)-(a.o.seen?.[a.k]||0)).slice(0,2).map(({i,o,k})=>{
    const v=o.last?.[k]??versions(o,k)[0]?.version??0
    const restart=valid&&m.id===o.id&&m.k===k&&m.v===v
    const name=label(i)+' '+title(i)+' '+(restart?'从头 · ':'')+ver(v)+'，打开'
    return btn(readAction(o,k,v),`<img alt="" src="${asset(art(i)+'.webp')}"><span class="chip">${label(i)}</span>${recentCardTitle(i)}<small>${restart?'从头 · ':''}${ver(v)}</small>`,'card','aria-label="'+esc(name)+'" style="display:grid;grid-template-columns:minmax(0,1fr);grid-template-rows:auto 1fr auto;gap:0;align-items:start"')
  }).join('')+'</div>':''
  const continuation=valid?`<div class="home-continuation"><div class="home-resume-text"><div class="kicker">${icon('mark')}上次读到</div><strong>${esc(title(i))}</strong><small>${esc(location(m))}</small></div>${btn('resume','继续阅读'+icon('arrow'),'primary')}</div>`:
    issue?`<div class="home-continuation"><div class="home-resume-text"><strong>阅读位置待核对</strong><small>${esc(issue)}</small></div>${btn(has?'learn':'collect',has?'打开资料库':'收资料','link')}</div>`:
    has?`<div class="home-continuation"><div class="home-resume-text"><strong>尚未保存阅读位置</strong><small>本机已留存 ${has} 份资料。</small></div>${btn('learn','打开资料库','link')}</div>`:
    '<div class="home-continuation home-empty-recent">'+icon('book')+'<div><strong>收下第一份资料</strong><small>尚无阅读记录，文件、链接、笔记或经验均可在本机保留。</small></div></div>'
  return `<section class="home-orbit-intro${has?' home-has-materials':''}" aria-label="工作台搜索与导入">
      <p class="home-greeting">${esc(greeting)} · ${esc(today)}</p>
      <h1>今天想探索什么？</h1>
      <div class="home-command" role="group" aria-label="搜索或导入资料">
        ${btn('search',icon('search')+'<span>搜索本机资料</span>','home-search','aria-label="搜索本机资料"')}
        ${btn('collect',icon('add')+'<span>导入资料</span>','home-import')}
      </div>
    </section>
    <section class="panel home-peer" aria-label="最近资料">
      <div class="between home-peer-heading"><h2>最近资料</h2>${has&&valid?btn('learn','查看全部'+arrow,'link'):''}</div>
      ${continuation}
      ${has&&!recent.length?'<small class="home-recent-caption">本机收集的资料 · 尚未打开</small>':''}
      ${recentCards}
    </section>
    <section class="panel home-peer" aria-label="桌面交接">
      <div class="between home-peer-heading"><h2>桌面交接</h2>${device()}</div>
      ${btn('queue',icon('tray')+'<span>交接队列<small>'+(waiting()?waiting()+' 批资料待发':'暂无待发资料')+'</small></span>'+arrow,'row')}
      ${btn('import',icon('file')+'<span>导入交接文件<small>工作区文件、回执或已有副本</small></span>'+arrow,'row')}
    </section>`
}
// Only the current page is mounted. Keep offsets in memory, separate from
// the saved shelf, original operations, handoff cursors and reading positions.
const localPages={learn:0,search:0,notes:0,queue:0,resources:0}
const batchPageSize=6
function localWindow(scope,items,size=24,anchor=-1){
  const total=items.length,count=Math.ceil(total/size)
  const index=anchor>=0?Math.floor(anchor/size):Math.max(0,Math.min(count-1,localPages[scope]))
  localPages[scope]=index
  const start=index*size,end=Math.min(total,start+size)
  return {scope,total,count,index,items:items.slice(start,end),start,end}
}
function localRange(view){
  const {scope,total,count,index,start,end}=view
  const unit=scope==='queue'?'批':'项'
  const status='<small '+(scope==='resources'?'id="resource-count" ':'')+'role="status" aria-live="polite">'+
    total+' '+unit+(count>1?' · '+(start+1)+'–'+end:'')+'</small>'
  if(count<=1)return scope==='resources'?status:''
  const options=Array.from({length:count},(_,n)=>'<option value="'+n+'"'+(index===n?' selected':'')+'>'+
    (n+1)+' / '+count+' 页</option>').join('')
  const name={learn:'本机资料',notes:'阅读批注',search:'搜索结果',queue:'交接队列',resources:'我的资源'}[scope]
  return '<div class="local-range">'+status+'<select data-range="'+scope+'" aria-label="'+name+'页码">'+options+'</select></div>'
}
function localFooter({scope,index,count}){
  if(count<=1)return ''
  const turn=(n,label)=>btn('local-page:'+scope+':'+n,label,'',n<0||n>=count?'disabled':'')
  return '<div class="local-pages" role="group" aria-label="翻页">'+turn(index-1,'上一页')+
    btn('local-top:'+scope,'本页顶部','link')+turn(index+1,'下一页')+'</div>'
}
function focusLocalPage(scope,top=false){
  const picker=main.querySelector('[data-range="'+scope+'"]')
  const list=scope==='resources'?$('.resource-list'):$('#results')
  const target=top||scope==='notes'||scope==='queue'?picker:list?.querySelector('.resource-tile,.row')
  if(!target)return
  target.focus({preventScroll:true})
  if(scope==='notes')picker.scrollIntoView({block:'start'})
  else main.scrollTop=0
  const rect=target.getBoundingClientRect(),bounds=main.getBoundingClientRect()
  if(rect.top<bounds.top||rect.bottom>bounds.bottom)target.scrollIntoView({block:'nearest'})
}
async function turnLocalPage(scope,n){
  if(!Object.hasOwn(localPages,scope)||!Number.isSafeInteger(n)||n<0)return
  if(scope==='resources'){
    if(await checkResourceRevision()||resourceUI.blocked)return
    resourceUI.selected='';resourceUI.focus='';resourceUI.scroll=0
    localPages.resources=n
    resourceResults()
  }else{
    localPages[scope]=n
    if(scope==='search')renderSearchResults()
    else {main.innerHTML=scope==='queue'?queue():learn();markWallText()}
  }
  focusLocalPage(scope)
}
function libraryRows(items,search=false){
  const view=localWindow(search?'search':'learn',items)
  return localRange(view)+(view.items.map(row).join('')||'<div class="pad">还没有资料。'+btn('collect','收资料','link')+'</div>')+localFooter(view)
}
function learn(search=false){
  const notes=search?null:localWindow('notes',state.ops.filter(o=>o.progress?.note))
  return '<section class="panel mobile-library-peer"><h1>'+(search?'搜索本机资料':'资料库')+'</h1>'+
    (search?'<input id="query" type="search" placeholder="搜索本机文件名、链接和笔记" aria-label="搜索本机资料">':
     (state.mark?(markState(state.mark)?'<p>'+esc(markState(state.mark))+'</p>':btn('resume',icon('mark')+'<span>继续阅读<small>'+esc(location(state.mark))+'</small></span>'+arrow,'row library-resume')):'')+heading('本机资料'))+
    '<div id="results" class="mobile-library-results">'+(search?'':libraryRows(rows()))+'</div>'+
    (notes?.total?heading('阅读批注')+localRange(notes)+notes.items.map(o=>`<article><small>${esc(o.title)} · V${o.progress.pin.version}</small><p>${esc(o.progress.note)}</p><small>${esc(at(o.progress.pin.locator))} · ${status(o)}</small></article>`).join('')+localFooter(notes):'')+'</section>'
}
function collectPage(){
  return `<form id="capture"><div class="between capture-heading"><h1>收集</h1>${btn('queue','队列 · '+waiting()+arrow,'pill')}</div>
    <small id="capture-draft-status" role="status" hidden>草稿未保存。切换页面后可回到收集继续；刷新或关闭可能丢失。</small>
    <label class="picker">${icon('add')}<b>选择本地文件</b><small>文本 PDF 或 SRT 字幕 · 共 8 MiB 以内</small><input type="file" multiple accept=".pdf,.srt" id="files"></label>
    <div id="capture-selection" class="between" hidden><small id="chosen"></small>${btn('clear-capture-files','清除已选文件','link')}</div>
    <label>网页链接<input type="url" id="url" placeholder="https://" autocomplete="off"></label>
    <label>笔记、灵感与经验<textarea id="note" rows="3" placeholder="记录想法、心得或工作经验"></textarea></label>
    ${btn('capture','保存到手机','primary wide')}
    <div class="notice" role="alert" hidden></div>
  </form><p>无需配对。链接只保存地址，资料不会自动交给 AI。</p>
  <details><summary>哪些内容要在桌面处理</summary><p>扫描件和照片可在桌面识别，无字幕媒体可在桌面转写。你可以随时对照原件核对结果。</p></details>
  ${btn('import','导入桌面交接文件'+arrow,'link')}`
}
function queue(){
  const view=localWindow('queue',state.ops,batchPageSize)
  return `<div class="between"><h1>交接队列</h1>${device()}</div>
  <p>资料包需手动交给桌面的“手机收件”。带回回执后，才能确认桌面已收件。</p>${btn('import',icon('file')+'导入交接文件','wide')}
  ${localRange(view)}${view.items.map(o=>{
    const d=o.ack?.desktop
    const delivery=deliveryState(state.target,o)
    const already=state.ops.some(x=>x.replayOf===o.id)
    const conflict=!stale(o)&&!o.choice&&d&&d.status&&(d.status==='desktop_only'||d.place&&d.place.anchor_id!==o.progress?.pin.place.anchor_id)
    return `<article data-batch tabindex="-1"><div class="between"><b class="flag">${status(o)}</b><small>${o.progress?'阅读续点与批注':o.items.length+' 项'}</small></div>
      ${o.items.map((i,k)=>row({o,i,k})).join('')}
      ${o.progress?'<h3>'+esc(o.title)+'</h3><small>手机 · '+esc(at(o.progress.pin.locator))+' · V'+o.progress.pin.version+'</small><p>'+esc(o.progress.note)+'</p><small>仅供独立示例使用。桌面“手机收件”不接收续点和批注。</small>':''}
      ${!stale(o)&&o.choice?'<small>独立示例已返回选择记录，手机阅读进度保持不变。</small>':''}
      ${conflict?'<div class="notice"><b>有两处续点</b><p>桌面 · '+(d.locator?esc(at(d.locator)):'另一处位置')+'</p><small>两条记录都已保留。可在独立示例中选择续点。</small></div>':''}
      ${o.copies.length?'<small>已留存阅读副本，原件仍可打开。</small>':o.sources?'<small>可读原件，解析和核对请在桌面进行。</small>':o.ack&&!stale(o)&&!o.progress?'<small>待桌面核对，尚未入库。</small>':''}
      ${stale(o)?'<p>工作区已更换或交接已撤销。手机原件和批注保留，不自动重发旧包。</p>'+
        (state.target&&!o.progress&&delivery==='retired_draft'?btn('redraft:'+o.id,'把未导出的草稿移到当前工作区','link'):'')+
        (!o.progress&&(delivery==='historical'||delivery==='unconfirmed')?'<small>请先在当前桌面收件箱核对，不能由旧回执或连接状态判断当前库。</small>'+
          (state.target?.workspace_id===o.target.workspace_id?btn('reconcile-request:'+o.id,'导出核查请求','link'):''):'')+
        (delivery==='reconciled_absent'?(already?'<small>已有后续重送草稿，请在那里核对。</small>':
          o.items.every(i=>i.content_base64)?btn('resend:'+o.id,'为当前收件箱创建重送草稿','link'):'<small>手机原件不可用，请重新取回原件。</small>'):'')+
        (delivery==='reconciled_present'?'<small>已复核当前收件记录，不代表已核对或正式入库。</small>':''):
        delivery==='pending'?btn('export:'+o.id,icon('send')+(!state.target?'先导入工作区文件':o.progress?'导出示例续点包':o.digest?'再次导出同一包':'导出交接包'),'wide'):''}
      <details><summary>交接记录</summary><small>操作 ID · ${o.id}</small><small>回执 · ${esc(o.ack?.receipt_id||'尚未带回')}</small></details>
    </article>`
  }).join('')||'<p>暂无交接内容。</p>'}${localFooter(view)}${btn('collect','再收一份'+icon('add'),'link')}`
}
function devicePage(){
  const t=state.target
  return '<h1>桌面交接</h1><article><b>'+icon('pc')+' 当前未直连</b><p>桌面开关机状态未知。可阅读手机副本、收资料、保留待发内容。</p><small>'+
   (t?'已记住工作区':'尚未指定工作区')+'</small>'+(t?'<details><summary>工作区详情</summary><small>工作区标识 · '+esc(t.workspace_id)+'<br>恢复代次 · '+esc(t.restore_epoch)+'</small></details>':'')+'</article>'+
   heading('通过文件交接')+'<ol><li>在桌面依次打开“资料库 → 导入导出与互通 → 原件与转换 → 手机收件”。点“导出交接目标”，再点“下载回件”，将工作区文件导入手机。</li>'+
   '<li>从手机队列导出资料包，在桌面点“选择手机资料包”。支持 PDF、字幕、笔记和链接。</li><li>将收件回执导入手机。桌面批准入库后，再导入入库回执。</li></ol>'+
   '<p>已有的固定版本副本仍可导入。桌面“手机收件”不能导出阅读副本，也不接收续点和批注。</p>'+
   btn('import','导入交接文件','primary wide')+btn('queue','打开交接队列'+arrow,'wide')+
   '<p>只导入来自自己桌面的文件。没有加密或签名，请妥善保管。撤销后不会远程删除已有副本。</p><p>手机资料、笔记与续读保存在此浏览器的本机副本。清除站点数据会丢失，需要保留的原件请另存、需送桌面的内容请从队列交接。应用离线缓存不等于资料。</p><small id="offline"></small>'
}
let pdf,loadingTask,renderTask
function dispose(){
  renderId++
  renderTask?.cancel()
  renderTask=null
  loadingTask?.destroy()
  loadingTask=null
  pdf=null
}
async function startRead(id,k,v,mark=null,action=null,annotationCursor){
  const origin=page==='reader'?null:{action,scroll:main.scrollTop,y:window.scrollY}
  const o=opBy(id),i=o?.items[k]
  ensure(i?.content_base64,'原件未下载，请从手机重新选择。')
  ensure(await sha(raw(i))===i.sha256&&(!mark||mark.sha===i.sha256),'原件校验失败。请重新取得原件。')
  const copy=versions(o,k).find(c=>c.version===v)
  ensure(!v||copy,'缺少固定版本，请导入对应的阅读副本。')
  let entries=copy?.pins
  let fallback=''
  if(!entries&&i.kind==='srt'){
    try{entries=cues(i)}catch{fallback='字幕无法定位。保留原文，请在桌面核对。'}
  }
  dispose()
  if(i.kind==='pdf'){
    try{
      const lib=await import(asset('pdf.mjs'))
      lib.GlobalWorkerOptions.workerSrc=asset('pdf.worker.mjs')
      loadingTask=lib.getDocument({data:raw(i),isEvalSupported:false,useWasm:false,disableAutoFetch:true,disableStream:true,maxImageSize:8000000})
      pdf=await loadingTask.promise
      if(!entries)entries=Array.from({length:Math.min(pdf.numPages,5000)},(_,n)=>({locator:{page:n+1}}))
    }catch{fallback='此设备不能显示这份 PDF。原件已保留，请在桌面打开。'}
  }
  const cursor=annotationCursor??mark?.cursor??0
  const entry=entries?.[cursor]
  if(annotationCursor!==undefined)ensure(entry,'批注定位不可用，请在资料库核对原件。')
  if(mark)ensure(entry&&mark.anchor===entry.place?.anchor_id&&JSON.stringify(mark.locator)===JSON.stringify(entry.locator),'保存的页段已不可定位。请带回同一版。')
  await save(s=>{
    const x=opBy(id,s),now=Date.now()
    x.seen={...x.seen,[k]:now};x.last={...x.last,[k]:v}
    resourceShelf(s).opened[resourceIdentity(s,x,k,copy)]=now
  })
  reader={id,k,v,cursor,entries,copy,fallback,note:mark?.note??state.notes?.[entry?.place?.anchor_id||[id,k,v,cursor].join('-')]??''}
  if(origin){back=page;readerOrigin=origin}
  show('reader',false,origin?null:'versions')
}
function reading(){
  const {id,k,v,entries,cursor,copy,fallback,note}=reader
  const o=opBy(id),i=o.items[k],entry=entries?.[cursor],l=entry?.locator
  const options=[...versions(o,k).map(c=>c.version),0]
  const list=options.map(n=>'<option value="'+n+'" '+(n===v?'selected':'')+'>'+ver(n)+(n&&n!==options[0]?' · 旧版':'')+'</option>').join('')
  return `<section class="panel reader-surface" aria-labelledby="reader-name">
    <div class="between"><small>${label(i)} · 本机可读</small>${options.length>1?'<select aria-label="选择版本" id="versions">'+list+'</select>':'<small class="reader-version-static">'+ver(v)+'</small>'}</div>
    <h1 id="reader-name" class="reader-title" tabindex="-1">${esc(title(i))}</h1>
    ${v&&v!==options[0]?'<div class="notice">正在读 V'+v+'，已留存 V'+options[0]+'。不会自动跳转。</div>':''}
    ${fallback?'<p class="notice">'+fallback+'</p>':''}
    ${entry?'<div class="between controls">'+ib('prev','back','上一处')+'<b>'+esc(at(l))+'</b>'+ib('next','arrow','下一处')+'</div>':''}
    ${pdf?'<canvas aria-label="PDF 原件"></canvas><small id="pdfStatus"></small>':''}
    ${i.kind==='srt'&&entry?'<div class="subtitle"><small>'+clock(l.start_ms)+' – '+clock(l.end_ms)+'</small><blockquote>'+esc(entry.quote)+'</blockquote><small>第 '+(cursor+1)+' / '+entries.length+' 处</small></div>':''}
    ${entry&&v&&i.kind==='pdf'?'<small>解析副本摘录 · 正文请对照原件</small><blockquote>'+esc(entry.quote)+'</blockquote>':''}
    ${!entry&&i.kind!=='pdf'?'<article class="original">'+esc(text(i))+'</article>':''}
    ${copy&&copy.total>entries.length?'<p>已带回前 '+entries.length+' 处。如有同一版本的后续副本，可按顺序导入。</p>':''}
    ${entry?`<label>阅读批注<textarea rows="2" id="annotation" placeholder="写下你对这一处的理解">${esc(note)}</textarea></label>
      ${btn('bookmark',icon('mark')+'读到这里','primary wide')}
      <small>${v&&!stale(o)?'续点和批注保存在手机。队列中的续点包仅供独立示例使用。':'续点和批注只保存在手机，不会同步到桌面。'}</small>`:''}
    <details><summary>来源、纠错与 AI 使用</summary><p>${esc(i.name)} · ${ver(v)}</p>
    <p>核对与纠错状态未带回。收集没有授予 AI 权限。请在桌面查看授权、研究证据和学习成果。</p>
    <p>想独立练习时，可在桌面学习库选择知识直接练习，无需创建课程。</p>
    <details><summary>技术详情（固定来源）</summary><small>原件 SHA-256 · ${i.sha256}</small>
    ${o.sources?'<small>资料 ID · '+esc(o.sources[k].source_id)+'</small>':''}
    ${v?'<small>解析 · '+esc(l.job_id)+' / '+l.attempt+'<br>结果 · '+l.result_sha256+'<br>锚 · '+esc(entry.place.anchor_id)+'</small>':''}</details></details>
    ${btn('original','另存原件','link')}
    </section>`
}
async function paintPdf(){
  const token=++renderId,canvas=$('main canvas')
  renderTask?.cancel()
  if(!canvas||!pdf)return
  try{
    const loc=reader.entries[reader.cursor].locator
    const p=await pdf.getPage(loc.page||Number(loc.path[0].slice(5)))
    if(token!==renderId)return
    const viewport=p.getViewport({scale:Math.min(2,canvas.clientWidth*devicePixelRatio/p.getViewport({scale:1}).width)})
    ensure(viewport.width*viewport.height<8000000,'页面太大')
    canvas.width=viewport.width;canvas.height=viewport.height
    renderTask=p.render({canvasContext:canvas.getContext('2d'),viewport})
    await renderTask.promise
    if(token===renderId)$('#pdfStatus').textContent='原件 · 第 '+p.pageNumber+' / '+pdf.numPages+' 页'
  }catch{if(token===renderId)$('#pdfStatus').textContent='此页无法展示，请在桌面查看原件。'}
}
async function bookmark(){
  const {id,k,v,cursor,entries}=reader
  const pin=entries[cursor]
  const note=$('#annotation').value
  ensure(bytes(note).length<=4096,'批注过长，请缩短到 4096 字节以内。')
  await save(s=>{
    const o=opBy(id,s)
    s.mark={id,k,v,cursor,locator:pin.locator,anchor:pin.place?.anchor_id,note,sha:o.items[k].sha256}
    const key=pin.place?.anchor_id||[id,k,v,cursor].join('-')
    const noted=resourceShelf(s).noted
    if(note.trim()){
      const ref=resourceIdentity(s,o,k,reader.copy),now=Date.now()
      const old=noted[key]?.ref===ref?noted[key]:null
      if(!old||s.notes?.[key]!==note)noted[key]={ref,added:old?.added??(s.notes?.[key]?.trim()?0:now),updated:now}
    }else delete noted[key]
    s.notes={...s.notes,[key]:note}
    if(v&&!stale(o)){
      const progress={pin,note}
      if(!s.ops.some(x=>same(x.target,o.target)&&JSON.stringify(x.progress)===JSON.stringify(progress)))
        s.ops.unshift({id:uuid(),items:[],progress,title:title(o.items[k]),copies:[],target:o.target})
    }
  })
  show('home');toast('已保存到手机')
}
// BEGIN GENERATED DESKTOP APPEARANCE
// appearance.ts:d3b78f82e88598267a481a4d932534b6b9b0dd292f1e15ecdbbc9652d178a2e6 material.ts:b90a1e8e05b1692ce75b57d00538b4d6c2c0313b7ea12f095efee3565a423e15 surfaceAppearance.ts:ec8426b1ce8868d1e6493b2d8b79d2ea4c7dc36148adef6eb56d903d713b914a advancedAppearance.ts:f1b69c2f44bfaf8b3a71abba49f61023822d07baf737edc4f211371237db075a wallReadability.ts:904e698298ef1566d3d139d4c92a49fc5216127c3934e2ba10ef1d31b237747b materialReadability.ts:52032060d708bf9172e4e8f44ea641216978ce59d76e53111692a0614b401a5e theme.ts:27cb8d1884936237823dc04d69840a6d6f281499558e39fabe856177d56c9fcf themes.css:d07f17e03291d3d448ccd301a7dfc52179eb59c20f2c985f0b532d47dac923fb OpticalLayer.tsx:298c5108f9c5f74ce4634df360d1de70320d5af14fb9a0f45555475d49f1d028 builtinWallpapers.ts:d9ae159eedc3ba75bd3005ffe3cb26cec33d4b42238c6f7db2eee20b8f8d2065 sideglass-authority.css:837bcf397421385b63656f0a1cdee6e6242db18d71d7265805cbc5a8e6b1452f business-glass.css:73d5b9add9a00af6f28a5e4fb0b5f5d557c8723403872acba58c3e3646f44b48 AppearanceEditor.tsx:beb77f66d7e5d4e273d85eb23c1c0bdd281cba349de118780b394c97abf9bbf7 MaterialControls.tsx:6ba62485456bda36e215f322e87e5d845dd31e5c8da82103bf5dbc9be791600d
var AAOSAppearanceContract=(()=>{var be=Object.defineProperty;var dt=Object.getOwnPropertyDescriptor;var ut=Object.getOwnPropertyNames;var ft=Object.prototype.hasOwnProperty;var pt=(e,t)=>{for(var n in t)be(e,n,{get:t[n],enumerable:!0})},ht=(e,t,n,a)=>{if(t&&typeof t=="object"||typeof t=="function")for(let i of ut(t))!ft.call(e,i)&&i!==n&&be(e,i,{get:()=>t[i],enumerable:!(a=dt(t,i))||a.enumerable});return e};var mt=e=>ht(be({},"__esModule",{value:!0}),e);var Nt={};pt(Nt,{DEFAULT_PALETTES:()=>X,PALETTE_FIELDS:()=>D,SYSTEM_THEME_QUERY:()=>Re,TONE_LIMITS:()=>ue,accentInk:()=>re,applyMaterial:()=>Wt,applyPalette:()=>Ne,applySurfaceAppearance:()=>Ke,baseFinish:()=>U,chooseBackgroundKind:()=>Ct,chooseLocalImage:()=>Bt,coverImageRect:()=>ot,limits:()=>ye,localBackground:()=>Fe,mountMaterialReadability:()=>tt,mountWallpaperReadability:()=>Qe,neutralTone:()=>fe,paint:()=>Ot,paletteError:()=>Gt,persistSurfaceAppearance:()=>Je,readPalettes:()=>jt,readSurfaceAppearance:()=>Ye,readThemeMode:()=>at,resolveTheme:()=>rt,restoreDefaultBackgroundPalette:()=>Ft,savePalettes:()=>Ht,usesApprovedSideglass:()=>Le,validAmbientTone:()=>he,validFinish:()=>_t,writeThemePreference:()=>it});var gt=[{value:"silver",label:"\u94F6\u96FE"},{value:"apricot",label:"\u674F\u5149"},{value:"jade",label:"\u78A7\u6D41"},{value:"violet",label:"\u66AE\u7D2B"}];function Be(e){return gt.some(t=>t.value===e)}var U={kind:"pearl",stop:"#adbddd",angle:125,fit:"cover",x:50,y:50,size:100,veil:75,transparency:42,blur:2,refraction:28,light:65,shadow:24,motion:45,solidControls:!1},ye={angle:360,x:100,y:100,size:200,veil:100,transparency:85,blur:12,refraction:52,light:100,shadow:100,motion:100},ce=55e4;function J(e,t=!1){if(!e||typeof e!="object"||Array.isArray(e))return!1;let n=e;if(Object.keys(n).some(r=>!Object.hasOwn(U,r)&&!["image","videoId","videoPoster","videoPaused","builtinWallpaper"].includes(r))||!["pearl","solid","gradient","image","video"].includes(n.kind)||!["cover","contain","tile"].includes(n.fit)||typeof n.solidControls!="boolean"||typeof n.stop!="string"||!/^#[0-9a-f]{6}$/i.test(n.stop)||Object.entries(ye).some(([r,s])=>{let d=n[r];return!Number.isInteger(d)||d<(r==="size"?50:0)||d>s}))return!1;let a=r=>typeof r=="string"&&r.length<=ce&&/^data:image\/jpeg;base64,\/9j\/[a-zA-Z0-9+/]+={0,2}$/.test(r),i=["videoId","videoPoster","videoPaused","builtinWallpaper"];return n.kind==="video"?Object.hasOwn(n,"image")||typeof n.videoPaused!="boolean"||n.fit==="tile"?!1:Object.hasOwn(n,"builtinWallpaper")?Be(n.builtinWallpaper)&&!Object.hasOwn(n,"videoId")&&!Object.hasOwn(n,"videoPoster"):t&&typeof n.videoId=="string"&&/^[a-f0-9]{32}$/.test(n.videoId)&&a(n.videoPoster):i.some(r=>Object.hasOwn(n,r))?!1:n.kind!=="image"?!Object.hasOwn(n,"image"):t&&a(n.image)}async function Fe(e){if(e.size>8*1024*1024||e.size<24)throw Error("size");let t=new DataView(await e.arrayBuffer()),n=0,a=0;if(t.getUint32(0)===2303741511&&t.getUint32(4)===218765834&&t.getUint32(12)===1229472850)n=t.getUint32(16),a=t.getUint32(20);else if(t.getUint16(0)===65496)for(let r=2;r+9<t.byteLength&&t.getUint8(r)===255;){let s=t.getUint8(r+1),d=t.getUint16(r+2);if(d<2||s===218)break;if([192,193,194].includes(s)){a=t.getUint16(r+5),n=t.getUint16(r+7);break}r+=2+d}if(!n||!a||n*a>24e6||Math.max(n,a)>1e4)throw Error("dimensions");let i=await createImageBitmap(e);try{let r=document.createElement("canvas"),s=Math.min(1,1600/Math.max(i.width,i.height));r.width=Math.max(1,Math.round(i.width*s)),r.height=Math.max(1,Math.round(i.height*s));let d=r.getContext("2d");if(!d)throw Error("canvas");d.fillStyle="#fff",d.fillRect(0,0,r.width,r.height),d.drawImage(i,0,0,r.width,r.height);for(let p of[.85,.68,.5,.34]){let l=r.toDataURL("image/jpeg",p);if(l.startsWith("data:image/jpeg;base64,")&&l.length<=ce)return l}throw Error("image")}finally{i.close()}}var D=[["canvas","\u754C\u9762\u5E95\u8272"],["panel","\u9605\u8BFB\u9762"],["text","\u6B63\u6587"],["muted","\u8F85\u52A9\u6587\u5B57"],["accent","\u5F3A\u8C03\u8272"],["outline","\u63A7\u4EF6\u8FB9\u754C"]],X={white:{name:"\u73CD\u73E0\u767D",canvas:"#f5f5f7",panel:"#ffffff",text:"#1d1d1f",muted:"#505056",accent:"#0066cc",outline:"#85858a"},black:{name:"\u6DF1\u9083\u9ED1",canvas:"#101012",panel:"#171719",text:"#f5f5f5",muted:"#b8b8ba",accent:"#4c9bff",outline:"#929294"}},je="aaos.ui.appearance.v1",He=/^#[0-9a-f]{6}$/i,bt=4096,yt=e=>e.trim().length>0&&e.length<=40&&!/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(e);function de(e){let t=[1,3,5].map(n=>{let a=parseInt(e.slice(n,n+2),16)/255;return a<=.04045?a/12.92:((a+.055)/1.055)**2.4});return t[0]*.2126+t[1]*.7152+t[2]*.0722}function K(e,t){let n=de(e),a=de(t);return(Math.max(n,a)+.05)/(Math.min(n,a)+.05)}function We(e,t,n){return"#"+[1,3,5].map(a=>Math.round(parseInt(e.slice(a,a+2),16)*(1-n)+parseInt(t.slice(a,a+2),16)*n).toString(16).padStart(2,"0")).join("")}function re(e){return K(e,"#ffffff")>=K(e,"#000000")?"#ffffff":"#000000"}function ve(e,t){if(!yt(e.name))return"\u65B9\u6848\u540D\u79F0\u987B\u4E3A 1\u201340 \u4E2A\u5B57\u7B26\uFF0C\u4E0D\u80FD\u542B\u63A7\u5236\u5B57\u7B26\u3002";if(D.some(([l])=>!He.test(e[l])))return"\u989C\u8272\u987B\u4E3A\u516D\u4F4D HEX\uFF0C\u4F8B\u5982 #0066CC\u3002";if(e.finish&&!J(e.finish,!0))return"\u80CC\u666F\u6216\u6750\u8D28\u53C2\u6570\u65E0\u6548\u3002";let{canvas:n,panel:a,text:i,muted:r,accent:s,outline:d}=e;if([n,a].some(l=>t==="white"?de(l)<.62:de(l)>.1))return t==="white"?"\u73CD\u73E0\u767D\u65B9\u6848\u7684\u5E95\u8272\u548C\u9605\u8BFB\u9762\u987B\u4FDD\u6301\u6D45\u8272\u3002":"\u6DF1\u9083\u9ED1\u65B9\u6848\u7684\u5E95\u8272\u548C\u9605\u8BFB\u9762\u987B\u4FDD\u6301\u6DF1\u8272\u3002";let p=[n,a,We(a,n,.72),We(a,s,.06)];for(let[l,m]of D.slice(2)){let g=Math.min(...p.map(c=>K(e[l],c))),o=l==="outline"?3:4.5;if(g<o)return`${m}\u5BF9\u6BD4\u5EA6\u4E0D\u8DB3\uFF08\u6700\u4F4E ${g.toFixed(2)}:1\uFF0C\u9700 ${o}:1\uFF09\u3002`}return K(s,re(s))<4.5||K(i,a)<4.5||K(r,a)<4.5||K(d,n)<3?"\u5F53\u524D\u989C\u8272\u7EC4\u5408\u672A\u8FBE\u5230\u53EF\u8BFB\u6027\u8981\u6C42\u3002":null}function ae(e){return typeof e=="object"&&e!==null&&!Array.isArray(e)}function vt(e,t,n=!1){if(!ae(e)||Object.keys(e).length!==D.length+1+Number(Object.hasOwn(e,"finish"))||typeof e.name!="string")return null;let a={name:e.name.trim()};if(Object.hasOwn(e,"finish"))if(J(e.finish,n))a.finish=e.finish;else if(n&&ae(e.finish)&&["image","video"].includes(String(e.finish.kind))){let{image:i,videoId:r,videoPoster:s,videoPaused:d,builtinWallpaper:p,...l}=e.finish,m={...l,kind:"solid"};if(!J(m,!0))return null;a.finish=m}else return null;for(let[i]of D){let r=e[i];if(typeof r!="string"||!He.test(r))return null;a[i]=r.toLowerCase()}return ve(a,t)?null:a}function wt(e){let t={palettes:{},recovered:{}};try{let n=(e??globalThis.localStorage).getItem(je);if(!n||n.length>2*ce+2*bt)return t;let a=JSON.parse(n);if(!ae(a)||a.version!==1||Object.keys(a).some(i=>!["version","white","black"].includes(i)))return t;for(let i of["white","black"]){let r=a[i],s=vt(r,i,!0);s&&(t.palettes[i]=s,ae(r)&&ae(r.finish)&&["image","video"].includes(String(r.finish.kind))&&s.finish?.kind==="solid"&&(t.recovered[i]=!0))}return t}catch{return{palettes:{},recovered:{}}}}function _e(e){return wt(e).palettes}function Ge(e,t){try{return(t??globalThis.localStorage).setItem(je,JSON.stringify({version:1,...e})),!0}catch{return!1}}function Ne(e,t=document.documentElement){let n=X[t.dataset.aaosTheme==="white"?"white":"black"];t.style.setProperty("--palette-default-ink",re(n.accent));for(let[a]of D)t.style.setProperty("--palette-default-"+a,n[a]),e?t.style.setProperty(`--appearance-${a}`,e[a]):t.style.removeProperty(`--appearance-${a}`);e?t.style.setProperty("--appearance-on-accent",re(e.accent)):t.style.removeProperty("--appearance-on-accent")}var Q="aaos-advanced-appearance-change";function we(){return{reading:"100",corners:"standard",spacing:"standard",edge:"standard"}}var Ue={100:"1",110:"1.1",125:"1.25"},De={crisp:["-5px","-5px","-2px"],standard:["0px","0px","0px"],soft:["5px","4px","2px"]},$e={compact:["-4px","-1px"],standard:["0px","0px"],spacious:["4px","1px"]};function xe(e){if(!e||typeof e!="object"||Array.isArray(e))return!1;let t=e;return Object.keys(t).length===4&&Object.hasOwn(t,"reading")&&Object.hasOwn(t,"corners")&&Object.hasOwn(t,"spacing")&&Object.hasOwn(t,"edge")&&typeof t.reading=="string"&&Object.hasOwn(Ue,t.reading)&&typeof t.corners=="string"&&Object.hasOwn(De,t.corners)&&typeof t.spacing=="string"&&Object.hasOwn($e,t.spacing)&&(t.edge==="standard"||t.edge==="clear")}function Ve(e,t=document.documentElement){if(!xe(e))return;let n=De[e.corners],a=$e[e.spacing],i=[["--aaos-advanced-reading-scale",e.reading==="100"?void 0:Ue[e.reading]],["--aaos-advanced-stage-radius-delta",e.corners==="standard"?void 0:n[0]],["--aaos-advanced-rail-radius-delta",e.corners==="standard"?void 0:n[1]],["--aaos-advanced-sample-radius-delta",e.corners==="standard"?void 0:n[2]],["--aaos-advanced-content-padding-delta",e.spacing==="standard"?void 0:a[0]],["--aaos-advanced-sample-padding-delta",e.spacing==="standard"?void 0:a[1]]],r=!1;for(let[d,p]of i)t.style.getPropertyValue(d)!==(p??"")&&(p?t.style.setProperty(d,p):t.style.removeProperty(d),r=!0);let s=e.edge==="clear";t.hasAttribute("data-aaos-edge-clear")!==s&&(s?t.setAttribute("data-aaos-edge-clear","true"):t.removeAttribute("data-aaos-edge-clear"),r=!0),r&&t.dispatchEvent(new Event(Q,{bubbles:!0}))}var ke="aaos.ui.surface.v1",ue={hue:360,saturation:100,lightness:100,strength:25};function fe(){return{hue:205,saturation:35,lightness:65,strength:0}}function qe(){return{style:"sideglass",tones:{white:fe(),black:fe()},advanced:we()}}function pe(e){return typeof e=="object"&&e!==null&&!Array.isArray(e)}function ie(e,t){return Object.keys(e).length===t.length&&t.every(n=>Object.hasOwn(e,n))}function he(e){return pe(e)&&ie(e,Object.keys(ue))&&Object.entries(ue).every(([t,n])=>{let a=e[t];return typeof a=="number"&&Number.isInteger(a)&&a>=0&&a<=n})}function ze(e){return pe(e)&&ie(e,["style","tones","advanced"])&&(e.style==="sideglass"||e.style==="classic-flat")&&pe(e.tones)&&ie(e.tones,["white","black"])&&he(e.tones.white)&&he(e.tones.black)&&xe(e.advanced)}function xt(e){if(!(!e||e.length>2048))try{let t=JSON.parse(e);if(!pe(t))return;let n=t.version===1&&ie(t,["version","style","tones"]),a=t.version===2&&ie(t,["version","style","tones","advanced"]);if(!n&&!a)return;let i={style:t.style,tones:t.tones,advanced:n?we():t.advanced};return ze(i)?i:void 0}catch{return}}function Ye(e){try{return xt((e??globalThis.localStorage).getItem(ke))??qe()}catch{return qe()}}function Je(e,t){if(!ze(e))return!1;try{let n=t??globalThis.localStorage,a=JSON.stringify({version:2,style:e.style,tones:e.tones,advanced:e.advanced});return n.setItem(ke,a),n.getItem(ke)===a}catch{return!1}}function Me(e){return`hsl(${e.hue}, ${e.saturation}%, ${e.lightness}%)`}function Ke(e,t,n=document.documentElement){n.dataset.aaosSurfaceStyle=e.style;let a=e.tones[t];n.style.setProperty("--aaos-ambient-tone",Me(a)),n.style.setProperty("--aaos-ambient-strength",String(a.strength/100)),Ve(e.advanced,n)}var Ee=e=>[Number.parseInt(e.slice(1,3),16),Number.parseInt(e.slice(3,5),16),Number.parseInt(e.slice(5,7),16)],ee=([e,t,n])=>{let a=i=>i/255<=.04045?i/255/12.92:((i/255+.055)/1.055)**2.4;return .2126*a(e)+.7152*a(t)+.0722*a(n)},Se=(e,t,n)=>[e[0]*(1-n)+t[0]*n,e[1]*(1-n)+t[1]*n,e[2]*(1-n)+t[2]*n];function Pe(e,t,n,a,i=4.5){let r=p=>{let l=ee(Se(e,n,p)),m=ee(Se(t,n,p));return a.every(g=>{let o=ee(g),c=o<l?l:o>m?m:o;return(Math.max(o,c)+.05)/(Math.min(o,c)+.05)>=i})};if(r(0))return 0;if(!r(1))return 1;let s=0,d=1;for(let p=0;p<10;p++){let l=(s+d)/2;r(l)?d=l:s=l}return Math.min(1,Math.ceil(d*100)/100+.02)}function Xe(e,t,n,a,i=4.5){let r={backing:n,alpha:Pe(e,t,n,[a],i)};if(r.alpha===0)return r;let s=[17,17,20],d=[255,255,255],p=[{ink:s,backing:d,alpha:Pe(e,t,d,[s],i)},{ink:d,backing:s,alpha:Pe(e,t,s,[d],i)}],l=p.find(g=>g.alpha===0);if(l)return l;let m=p.find(g=>ee(g.backing)>.5==ee(n)>.5);return m.alpha+.03<r.alpha?m:r}function Qe(e,t,n,a=!1,i="window",r=!1){let s=typeof i=="string"?void 0:i,d=new Set,p=0,l=!1,m=0,g=new WeakMap,o=window.matchMedia("(forced-colors: active)"),c=window.matchMedia("(prefers-reduced-transparency: reduce)"),u=Ee(t.panel),w=Ee(t.text),P=Ee(t.muted),k=a?P:Se(w,P,.16);function x(E){E.removeAttribute("data-aaos-backdrop-guard"),E.removeAttribute("data-aaos-wall-ink"),E.style.removeProperty("--aaos-wall-readable-fill"),E.style.removeProperty("--aaos-wall-readable-ink"),d.delete(E)}function S(){if(l)return;if(!(n&&!o.matches&&!c.matches&&e.width>0&&e.height>0)){m++,d.forEach(x);return}let C=e.getContext("2d",{willReadFrequently:!0}),y=i==="window"?void 0:e.getBoundingClientRect(),T=e.width/Math.max(1,y?.width??innerWidth),R=e.height/Math.max(1,y?.height??innerHeight),I=y?.left??0,O=y?.top??0,b=new Set;for(let h of(s??document).querySelectorAll("[data-aaos-wall-readable]")){if(h.closest(s?"[hidden],[inert]":"[hidden],[inert],[aria-hidden=true]"))continue;let F=h.dataset.aaosWallReadable,W=(F==="large"?h.querySelector(":scope > span")??h:h).getBoundingClientRect(),_=Math.max(0,Math.floor((W.left-I)*T)),f=Math.max(0,Math.floor((W.top-O)*R)),V=Math.min(e.width,Math.ceil((W.right-I)*T)),j=Math.min(e.height,Math.ceil((W.bottom-O)*R));if(V<=_||j<=f||getComputedStyle(h).visibility!=="visible")continue;b.add(h);let q=[m,_,f,V,j].join(":");if(g.get(h)===q)continue;g.set(h,q);let L={backing:u,alpha:1};try{if(r)L=Xe([0,0,0],[255,255,255],u,F==="muted"?k:w,F==="large"?3.1:4.6);else if(C){let G=C.getImageData(_,f,V-_,j-f).data,z=[255,255,255],Y=[0,0,0];for(let H=0;H<G.length;H+=4)for(let B=0;B<3;B++)G[H+B]<z[B]&&(z[B]=G[H+B]),G[H+B]>Y[B]&&(Y[B]=G[H+B]);L=Xe(z,Y,u,F==="muted"?k:w,F==="large"?3.1:4.6)}}catch{}L.ink?(h.setAttribute("data-aaos-wall-ink",ee(L.ink)>.5?"light":"dark"),h.style.setProperty("--aaos-wall-readable-ink",`rgb(${L.ink.join(" ")})`)):(h.removeAttribute("data-aaos-wall-ink"),h.style.removeProperty("--aaos-wall-readable-ink")),L.alpha>0?(h.setAttribute("data-aaos-backdrop-guard","true"),h.style.setProperty("--aaos-wall-readable-fill",`rgb(${L.backing.join(" ")} / ${L.alpha})`)):(h.removeAttribute("data-aaos-backdrop-guard"),h.style.removeProperty("--aaos-wall-readable-fill")),L.alpha>0||L.ink?d.add(h):x(h)}for(let h of d)b.has(h)||(g.delete(h),x(h))}let v=()=>{!n||l||p||(p=requestAnimationFrame(()=>{p=0,S()}))},A=n&&!s,M=A?new MutationObserver(v):null;return M?.observe(document.body,{childList:!0,subtree:!0,attributes:!0,attributeFilter:["hidden","data-sideglass-active-view","aria-hidden"]}),A&&(window.addEventListener("resize",v),window.addEventListener("hashchange",v),document.addEventListener("aaos-sideglass-dock-geometry",v,!0),document.addEventListener(Q,v),document.addEventListener("scroll",v,!0),o.addEventListener("change",v),c.addEventListener("change",v)),{refresh:()=>{m++,v()},dispose:()=>{l=!0,cancelAnimationFrame(p),M?.disconnect(),A&&(window.removeEventListener("resize",v),window.removeEventListener("hashchange",v),document.removeEventListener("aaos-sideglass-dock-geometry",v,!0),document.removeEventListener(Q,v),document.removeEventListener("scroll",v,!0),o.removeEventListener("change",v),c.removeEventListener("change",v)),d.forEach(x)}}}var me=e=>[1,3,5].map(t=>parseInt(e.slice(t,t+2),16)),se=e=>Math.max(0,Math.min(255,e)),oe=(e,t,n)=>[e[0]*(1-n)+t[0]*n,e[1]*(1-n)+t[1]*n,e[2]*(1-n)+t[2]*n],$=e=>e.reduce((t,n,a)=>t+[.2126,.7152,.0722][a]*(n/255<=.04045?n/3294.6:((n/255+.055)/1.055)**2.4),0);function kt(e,t,n,a){let i=$(e),r=Math.max(t,Math.min(n,i));return(Math.max(i,r)+.05)/(Math.min(i,r)+.05)>=a}function Mt(e,t,n,a,i=4.6){let r=p=>{let l=[255,255,255],m=[0,0,0];for(let g of t.length?t:[{rgb:n,alpha:0}]){let o=oe(oe(e.low,n,p),g.rgb,g.alpha),c=oe(oe(e.high,n,p),g.rgb,g.alpha);for(let u=0;u<3;u++)l[u]=Math.min(l[u],o[u]),m[u]=Math.max(m[u],c[u])}return a.every(g=>kt(g,$(l),$(m),i))};if(r(0))return{alpha:0,solid:!1};if(!r(1))return{alpha:1,solid:!0};let s=0,d=1;for(let p=0;p<10;p++){let l=(s+d)/2;r(l)?d=l:s=l}return{alpha:Math.min(1,Math.ceil(d*100)/100+.02),solid:!1}}function Et(e,t,n,a){let i=a?Math.min($(t),$(n)):Math.max($(t),$(n)),r=s=>a?$(s)>=i:$(s)<=i;if(r(e))return e;for(let s=1;s<=100;s++){let d=oe(e,t,s/100).map(Math.round);if(r(d))return d}return t}function Ae(e,t){if(e==="transparent")return{rgb:t,alpha:0};let n=e.match(/[-+]?(?:\d*\.)?\d+%?/g)?.map(i=>i.endsWith("%")?parseFloat(i)/100:parseFloat(i))??[];if(n.length<3||n.some(i=>!Number.isFinite(i)))return{rgb:t,alpha:0};let a=e.startsWith("color(srgb")?255:1;return{rgb:[se(n[0]*a),se(n[1]*a),se(n[2]*a)],alpha:Math.max(0,Math.min(1,n[3]??1))}}function Pt(e,t){if(!e||e==="none"||!/gradient\(/.test(e))return[{rgb:t,alpha:0}];let n=e.match(/color\(srgb [^)]*\)|rgba?\([^)]*\)|\btransparent\b/gi)??[];return n.length?n.map(a=>Ae(a,t)):[{rgb:t,alpha:0}]}function Ze(e,t){let n=e.alpha+t.alpha*(1-e.alpha);return n?{rgb:[0,1,2].map(a=>(e.rgb[a]*e.alpha+t.rgb[a]*t.alpha*(1-e.alpha))/n),alpha:n}:{rgb:t.rgb,alpha:0}}function St(e,t=1.5){let n=[.213,.715,.072],a=[0,0,0],i=[0,0,0];for(let r=0;r<3;r++)for(let s=0;s<3;s++){let d=(1-t)*n[s]+(r===s?t:0);a[r]+=d*(d>=0?e.low[s]:e.high[s]),i[r]+=d*(d>=0?e.high[s]:e.low[s])}return{low:a.map(se),high:i.map(se)}}function At(e,t,n,a=32){if(t<1||n<1||a<1||e.length!==t*n*4)throw Error("wall pixel dimensions");let i=Math.ceil(t/a),r=Math.ceil(n/a),s=new Uint8Array(i*r*3),d=new Uint8Array(i*r*3);s.fill(255);for(let p=0;p<r;p++)for(let l=0;l<i;l++){let m=(p*i+l)*3,g=l*a,o=Math.min(t,g+a),c=p*a,u=Math.min(n,c+a),w=255,P=255,k=255,x=0,S=0,v=0;for(let A=c;A<u;A++)for(let M=(A*t+g)*4,E=(A*t+o)*4;M<E;M+=4){let C=e[M],y=e[M+1],T=e[M+2];C<w&&(w=C),C>x&&(x=C),y<P&&(P=y),y>S&&(S=y),T<k&&(k=T),T>v&&(v=T)}s[m]=w,s[m+1]=P,s[m+2]=k,d[m]=x,d[m+1]=S,d[m+2]=v}return{width:t,height:n,size:a,cols:i,rows:r,low:s,high:d}}function Tt(e,t,n,a,i){let r=Math.max(0,Math.floor(t/e.size)),s=Math.max(0,Math.floor(n/e.size)),d=Math.min(e.cols,Math.ceil(a/e.size)),p=Math.min(e.rows,Math.ceil(i/e.size));if(d<=r||p<=s)throw Error("wall tile region");let l=[255,255,255],m=[0,0,0];for(let g=s;g<p;g++)for(let o=r;o<d;o++){let c=(g*e.cols+o)*3;for(let u=0;u<3;u++)e.low[c+u]<l[u]&&(l[u]=e.low[c+u]),e.high[c+u]>m[u]&&(m[u]=e.high[c+u])}return{low:l,high:m}}var Rt="body",et="header .ib, main .controls>button:not(:disabled)";function Lt(e){return e.matches(et)&&!e.closest("details:not([open])")}var Te=["main>.panel","main>article","main>.hero","main>.empty","#capture","nav",".home-command","#appearance-dialog[open]","main>details","main>.notice",et].join(",");function It(e,t){if(!(e instanceof Element))return;let n=e.closest(Te);if(!(!n||!n.matches("button,.home-search-bar"))&&!(t instanceof Node&&n.contains(t)))return n}function tt(e,t,n,a,i=!1){let r=document.documentElement,s=me(t.panel),d=me(t.text),p=me(t.muted),l=[d,p],m=new Set,g=new WeakMap,o=new WeakSet,c=new WeakMap,u=window.matchMedia("(forced-colors: active)"),w=window.matchMedia("(prefers-reduced-transparency: reduce)"),P=0,k=0,x=0,S=!1,v=-1,A,M=new WeakSet;function E(b){let h=c.get(b);h&&(b.style.getPropertyValue("background-color")==="var(--aaos-material-underlay)"&&(h.color?b.style.setProperty("background-color",h.color,h.colorPriority):b.style.removeProperty("background-color")),b.dataset.aaosMaterialGuard==="solid"&&b.style.getPropertyValue("background-image")==="none"&&(h.image?b.style.setProperty("background-image",h.image,h.imagePriority):b.style.removeProperty("background-image")),c.delete(b)),b.removeAttribute("data-aaos-material-guard"),b.style.removeProperty("--aaos-material-underlay"),m.delete(b)}function C(){if(S)return;if(!a||u.matches||w.matches||!e.width||!e.height){P++,m.forEach(E);return}let b=document.querySelector(Rt);if(!b)return;let h=e.getBoundingClientRect(),F=e.width/Math.max(1,h.width),te=e.height/Math.max(1,h.height),W=new Set,_=new Set;for(let f of[...b.querySelectorAll(Te),...document.querySelectorAll('.aaos-dialog-content[data-glass-surface="floating"]')]){if(f.closest("[hidden],[inert],[aria-hidden=true]"))continue;let V=f.closest(".space-view[data-space-page]");if(V&&V.getAttribute("data-sideglass-active-view")!=="true")continue;M.has(f)&&(M.delete(f),g.delete(f),E(f));let j=f.getBoundingClientRect(),q=getComputedStyle(f);if(j.width<=1||j.height<=1||q.visibility!=="visible")continue;let L=Math.ceil((parseFloat(q.backdropFilter?.match(/blur\(([^)]+)\)/)?.[1]??"0")||0)*3),G=Math.max(0,Math.floor((j.left-h.left-L)*F)),z=Math.max(0,Math.floor((j.top-h.top-L)*te)),Y=Math.min(e.width,Math.ceil((j.right-h.left+L)*F)),H=Math.min(e.height,Math.ceil((j.bottom-h.top+L)*te));if(Y<=G||H<=z)continue;W.add(f);let B=f.parentElement?.closest(Te),ne=Lt(f);if(B&&_.has(B)&&!ne&&f.dataset.businessGlassFrame!=="peer"&&!f.matches(".tide-areas,.aaos-secondary-rail,.tide-section-rail,.aaos-tabs-rail")){E(f),g.delete(f);continue}let Ie=f.matches("button,.home-search-bar"),Oe=[P,G,z,Y,H,Ie&&f.matches(":hover"),Ie&&f.matches(":focus-within"),ne?q.backgroundImage:"",ne?q.color:""].join(":");if(g.get(f)===Oe){o.has(f)&&_.add(f);continue}g.set(f,Oe),f.dataset.aaosMaterialGuard==="solid"&&E(f);let ge=getComputedStyle(f),Ce=ge.backgroundImage,le=c.get(f)?.base??Ae(ge.backgroundColor,s);if(Ce==="none"&&le.alpha===0&&!ne){E(f);continue}_.add(f),o.add(f);let ct=Pt(Ce,s).map(N=>Ze(N,le)),Z={alpha:1,solid:!1};try{if(!i&&v!==k){v=k,A=void 0;let N=e.getContext("2d",{willReadFrequently:!0});N&&(A=At(N.getImageData(0,0,e.width,e.height).data,e.width,e.height))}if(i||A){let N=ne?[...l,Ae(ge.color,s).rgb]:l;Z=Mt(i?{low:[0,0,0],high:[255,255,255]}:St(Tt(A,G,z,Y,H)),ct,s,N)}}catch{}if(Z.alpha>0){c.has(f)||c.set(f,{color:f.style.getPropertyValue("background-color"),colorPriority:f.style.getPropertyPriority("background-color"),image:f.style.getPropertyValue("background-image"),imagePriority:f.style.getPropertyPriority("background-image"),base:le}),f.dataset.aaosMaterialGuard=Z.solid?"solid":"underlay";let N=Z.solid?{rgb:s,alpha:1}:Ze(le,{rgb:s,alpha:Z.alpha});f.style.setProperty("--aaos-material-underlay",`rgb(${N.rgb.join(" ")} / ${N.alpha})`),f.style.setProperty("background-color","var(--aaos-material-underlay)"),Z.solid&&f.style.setProperty("background-image","none"),m.add(f)}else E(f)}for(let f of m)W.has(f)||(g.delete(f),E(f))}let y=()=>{!a||S||x||(x=requestAnimationFrame(()=>{x=0,C()}))},T=b=>{let h=It(b.target,b.relatedTarget);h&&(M.add(h),y())},R=["pointerover","pointerout","focusin","focusout"],I=a?new MutationObserver(y):null;if(I?.observe(document.body,{childList:!0,subtree:!0,attributes:!0,attributeFilter:["hidden","data-sideglass-active-view","aria-hidden","open"]}),I?.observe(r,{attributes:!0,attributeFilter:["style","data-aaos-theme","data-finish","data-aaos-surface-style"]}),a){for(let b of R)document.addEventListener(b,T,!0);window.addEventListener("resize",y),window.addEventListener("hashchange",y),document.addEventListener("aaos-sideglass-dock-geometry",y,!0),document.addEventListener(Q,y),document.addEventListener("scroll",y,!0),u.addEventListener("change",y),w.addEventListener("change",y)}let O=Et(me(t.accent),d,p,n);return r.style.setProperty("--aaos-readable-link-ink",`rgb(${O.join(" ")})`),{refresh:()=>{P++,k++,A=void 0,y()},dispose:()=>{if(S=!0,cancelAnimationFrame(x),I?.disconnect(),A=void 0,m.forEach(E),r.style.removeProperty("--aaos-readable-link-ink"),a){for(let b of R)document.removeEventListener(b,T,!0);window.removeEventListener("resize",y),window.removeEventListener("hashchange",y),document.removeEventListener("aaos-sideglass-dock-geometry",y,!0),document.removeEventListener(Q,y),document.removeEventListener("scroll",y,!0),u.removeEventListener("change",y),w.removeEventListener("change",y)}}}}var nt="aaos.ui.theme.v1",Re="(prefers-color-scheme: dark)";function at(e){try{let t=(e??globalThis.localStorage)?.getItem(nt);if(t==="black"||t==="system")return t}catch{}return"white"}function rt(e,t){return e!=="system"?e:t??globalThis.matchMedia?.(Re)?.matches?"black":"white"}function it(e,t){try{(t??globalThis.localStorage)?.setItem(nt,e)}catch{}}function Le(e,t){return(e.finish??U).kind==="pearl"&&e.canvas.toLowerCase()===X[t?"black":"white"].canvas.toLowerCase()}function ot(e,t,n,a){let i=Math.max(e/n,t/a);return{x:(e-n*i)/2,y:(t-a*i)/2,width:n*i,height:a*i}}function st(e,t){let n=X[t?"black":"white"];return(e.finish??U).kind==="pearl"&&D.every(([a])=>e[a].toLowerCase()===n[a].toLowerCase())}function Ot({source:e,colors:t,dark:n,surfaceStyle:a,ambientTone:i},r){let s=t.finish??U,d=e.clientWidth||globalThis.innerWidth,p=e.clientHeight||globalThis.innerHeight,l=Math.min(devicePixelRatio,1920/d,1200/p),m=Math.round(d*l),g=Math.round(p*l);e.width!==m&&(e.width=m),e.height!==g&&(e.height=g);let o=e.getContext("2d",{willReadFrequently:!0});if(!o)return;let c=e.width,u=e.height;if(o.fillStyle=t.canvas,o.fillRect(0,0,c,u),s.kind==="gradient"){let w=(s.angle-90)*Math.PI/180,P=Math.cos(w),k=Math.sin(w),x=(Math.abs(c*P)+Math.abs(u*k))/2,S=o.createLinearGradient(c/2-x*P,u/2-x*k,c/2+x*P,u/2+x*k);S.addColorStop(0,t.canvas),S.addColorStop(1,s.stop),o.fillStyle=S,o.fillRect(0,0,c,u)}else if(r&&s.kind==="image"){let w=s.size/100*(s.fit==="tile"?l:(s.fit==="cover"?Math.max:Math.min)(c/r.width,u/r.height)),P=r.width*w,k=r.height*w,x=(c-P)*s.x/100,S=(u-k)*s.y/100;if(s.fit==="tile"){let v=o.createPattern(r,"repeat");v&&(v.setTransform(new DOMMatrix().translate(x,S).scale(w)),o.fillStyle=v,o.fillRect(0,0,c,u))}else o.drawImage(r,x,S,P,k)}else if(r&&Le(t,n)){let w=ot(c,u,r.naturalWidth||r.width,r.naturalHeight||r.height);o.drawImage(r,w.x,w.y,w.width,w.height),n&&a==="sideglass"&&(o.fillStyle="#050b17",o.globalAlpha=.68,o.fillRect(0,0,c,u),o.globalAlpha=1)}else if(s.kind==="pearl"){let w=st(t,n),P=w?n?"#121214":"#f5f5f7":t.canvas;o.fillStyle=P,o.fillRect(0,0,c,u),o.globalAlpha=w?1:.14;let k=o.createRadialGradient(c*.63,0,0,c*.63,0,Math.max(c*.65,u));k.addColorStop(0,n?"#29292c":"#e8e8eb"),k.addColorStop(1,P),o.fillStyle=k,o.fillRect(0,0,c,u);let x=o.createRadialGradient(c*.06,u*.04,0,c*.06,u*.04,c*.58);x.addColorStop(0,n?"#3b3b4050":"#ffffffa0"),x.addColorStop(.52,n?"#30303328":"#fafafa50"),x.addColorStop(1,"#ffffff00"),o.fillStyle=x,o.fillRect(0,0,c,u);let S=o.createRadialGradient(c*.94,u*.14,0,c*.94,u*.14,c*.48);if(S.addColorStop(0,n?"#33333744":"#dedee330"),S.addColorStop(1,"#ffffff00"),o.fillStyle=S,o.fillRect(0,0,c,u),w){for(let[R,I,O]of[[c*.075,u*.015,c*.146],[c*.32,u*.032,c*.23],[c*.87,u*.025,c*.16]]){let b=o.createRadialGradient(R,I,0,R,I,O);b.addColorStop(0,n?"#878b9650":"#ffffffb0"),b.addColorStop(.32,n?"#68717f22":"#c5c9d240"),b.addColorStop(.55,n?"#9699a01e":"#ffffff42"),b.addColorStop(1,"#ffffff00"),o.fillStyle=b,o.fillRect(Math.max(0,R-O),0,Math.min(c,R+O)-Math.max(0,R-O),Math.min(u,I+O))}let v=o.createRadialGradient(c*.035,u*.24,0,c*.035,u*.24,c*.19);v.addColorStop(0,n?"#77778028":"#ffffffa0"),v.addColorStop(.42,n?"#43434b15":"#d6d8de45"),v.addColorStop(1,"#ffffff00"),o.fillStyle=v,o.fillRect(0,0,c*.28,u*.75);let A=(R,I,O,b,h,F,te)=>{let W=o.createLinearGradient(R-O,I-b,R+O,I+b);(n?["#b9cbe500","#a6b7d549","#e6eef266","#ddcdd64b","#a1b1d100"]:["#a8b8d000","#b2c6df42","#ffffffec","#e9d9cc60","#c7d4e100"]).forEach((f,V)=>W.addColorStop([0,.25,.49,.71,1][V],f)),o.save(),o.lineCap="round",o.beginPath(),o.ellipse(R,I,O,b,h,F,te),o.strokeStyle=W,o.shadowColor=n?"#bac7e044":"#ffffffb8",o.shadowBlur=Math.max(3,5*l),o.lineWidth=n?3*l:4*l,o.stroke(),o.shadowBlur=0,o.lineWidth=.85*l,o.stroke(),o.restore()},M=document.querySelector(".fusion-header .tide-areas")?.getBoundingClientRect(),E=M?.width?M.left*l:c*.19,C=M?.height?M.top*l:12*l,y=M?.width?M.width*l:c*.4,T=M?.height?M.height*l:52*l;o.save(),o.beginPath(),o.roundRect(E+2*l,C+2*l,y-4*l,T-4*l,Math.max(5,(T-4*l)/2)),o.clip(),o.globalAlpha=.6,A(E+y*.5,C+T*.18,y*.46,T*.53,-.065,.04,Math.PI*.96),A(E+y*.5,C+T*.19,y*.41,T*.41,-.065,.08,Math.PI*.92),o.restore()}o.globalAlpha=1}(s.kind==="gradient"||s.kind==="image")&&(o.globalAlpha=s.veil/100,o.fillStyle=t.canvas,o.fillRect(0,0,c,u),o.globalAlpha=1),i.strength>0&&(o.globalAlpha=i.strength/100,o.fillStyle=Me(i),o.fillRect(0,0,c,u),o.globalAlpha=1)}function lt(e,t){let n={...e,...t};return n.kind!=="image"&&delete n.image,n.kind!=="video"&&(delete n.videoId,delete n.videoPoster,delete n.videoPaused,delete n.builtinWallpaper),n.kind==="video"&&t.videoId&&delete n.builtinWallpaper,n.kind==="video"&&n.builtinWallpaper&&(delete n.videoId,delete n.videoPoster),n}function Ct(e,t){return(a=>lt(e,a))({kind:t,...t==="gradient"&&e.kind!=="gradient"?{veil:Math.min(e.veil,35)}:{}})}function Bt(e,t){return(a=>lt(e,a))({kind:"image",image:t,...e.kind!=="image"?{veil:Math.min(e.veil,35)}:{}})}function Ft(e,t){let n=X[t],{image:a,videoId:i,videoPoster:r,videoPaused:s,builtinWallpaper:d,...p}=e.finish??U;return{...e,canvas:n.canvas,finish:{...p,kind:"pearl"}}}function Wt(e,t,n){let a=e.colors.finish??U;t.style.setProperty("--lens-shadow",String(a.shadow/100)),t.dataset.finish=a.kind,st(e.colors,e.dark)?t.dataset.pearlStock="true":delete t.dataset.pearlStock,Le(e.colors,e.dark)&&n?t.dataset.sideglassBackdrop=e.surfaceStyle==="classic-flat"?"classic":"approved":delete t.dataset.sideglassBackdrop,t.dataset.opticalMotion=a.motion?"on":"off",t.dataset.sideglassSolid=a.solidControls?"true":"false",t.style.setProperty("--sideglass-plane-density",String(Math.max(74,100-a.transparency*.38))+"%"),t.style.setProperty("--sideglass-control-density",String(Math.max(67,100-a.transparency*.55))+"%");let i=(42-a.transparency)*.76;for(let[r,s]of[["pane-a",79],["pane-b",53],["pane-c",53],["pane-d",69],["control-a",88],["control-b",47],["control-c",38],["control-d",70]])t.style.setProperty("--sideglass-"+r,Math.min(100,Math.max(22,s+i))+"%");t.style.setProperty("--sideglass-pane-blur",(a.blur<=2?31*a.blur/2:31+(a.blur-2)*1.4)+"px"),t.style.setProperty("--sideglass-control-blur",(a.blur<=2?19*a.blur/2:19+(a.blur-2)*1.2)+"px")}function jt(...e){let t=_e(...e);for(let n of["white","black"]){let a=t[n];if(a?.finish?.kind==="video"){let{videoId:i,videoPoster:r,videoPaused:s,builtinWallpaper:d,...p}=a.finish;t[n]={...a,finish:{...p,kind:"solid"}}}}return t}function Ht(...e){return Object.values(e[0]).some(t=>t?.finish&&(!J(t.finish,!0)||t.finish.kind==="video"))?!1:Ge(...e)}function _t(e,t=!1){return J(e,t)&&e.kind!=="video"}function Gt(e,t){return e.finish?.kind==="video"?"\u52A8\u6001\u80CC\u666F\u4EC5\u5728\u684C\u9762\u53EF\u7528\u3002":ve(e,t)}return mt(Nt);})();
// END GENERATED DESKTOP APPEARANCE
// Mobile layout adapter only: all palette validation, background painting and
// material variables are projected above from the current desktop authority.
const pcAppearance=AAOSAppearanceContract
const stableAppearance=value=>Array.isArray(value)?value.map(stableAppearance):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(k=>[k,stableAppearance(value[k])])):value
const appearanceKeys=['aaos.ui.theme.v1','aaos.ui.appearance.v1','aaos.ui.surface.v1']
const systemAppearance=matchMedia(pcAppearance.SYSTEM_THEME_QUERY)
let uiMode,uiPalettes={},uiSurface,uiPreview=null,wallScene,wallImage,wallSignature='',wallEpoch=0,wallFrame=0
function readUiAppearance(){
  let mode
  try{mode=localStorage.getItem(appearanceKeys[0])}catch{}
  uiMode=['white','black','system'].includes(mode)?pcAppearance.readThemeMode():state.theme==='dark'?'black':'white'
  uiPalettes=pcAppearance.readPalettes();uiSurface=pcAppearance.readSurfaceAppearance()
}
function refreshWall(){
  if(!wallScene)return
  cancelAnimationFrame(wallFrame)
  wallFrame=requestAnimationFrame(()=>{
    pcAppearance.paint(wallScene,wallImage)
    pcAppearance.applyMaterial(wallScene,document.documentElement,wallImage)
    document.documentElement.dataset.mobileWallpaperReady='true'
    wallScene.source.dispatchEvent(new Event('paint'))
    wallReadability?.refresh();materialReadability?.refresh()
  })
}
let wallReadability,materialReadability
function markWallText(){
  document.querySelectorAll('main>h1,main>p,main>ol,main>.link,main>h2,main>h3,main>small,main>.between>h1,main>.between>h2,main>.between>small,main>.controls>b,main>label,.home-orbit-intro>h1,.home-orbit-intro>p').forEach(e=>{e.dataset.aaosWallReadable=e.matches('h1')?'large':e.matches('p,ol,small')?'muted':'text'})
  wallReadability?.refresh()
}
function applyTheme(){
  if(!uiSurface)readUiAppearance()
  const current=uiPreview??{mode:uiMode,palettes:uiPalettes,surface:uiSurface}
  const theme=pcAppearance.resolveTheme(current.mode,systemAppearance.matches),dark=theme==='black'
  const colors=current.palettes[theme]??pcAppearance.DEFAULT_PALETTES[theme], root=document.documentElement
  root.dataset.aaosTheme=theme
  root.dataset.theme=dark?'dark':'light'
  pcAppearance.applyPalette(current.palettes[theme]);pcAppearance.applySurfaceAppearance(current.surface,theme)
  $('meta[name="theme-color"]').content=colors.canvas
  const signature=JSON.stringify([theme,colors,current.surface])
  if(wallSignature===signature){markWallText();return}
  wallSignature=signature;wallImage=undefined
  const f=colors.finish??pcAppearance.baseFinish
  root.dataset.mobileWallpaperReady='false'
  wallScene={source:$('#appearance-wall'),colors,dark,surfaceStyle:current.surface.style,ambientTone:current.surface.tones[theme]}
  const epoch=++wallEpoch
  let src
  if(f.kind==='image'&&f.image)src=f.image
  else if(pcAppearance.usesApprovedSideglass(colors,dark))src=asset(current.surface.style==='classic-flat'?(dark?'night.webp':'sea.webp'):'lake.webp')
  root.dataset.mobileBackdrop=f.kind==='image'?'local-image':src?(current.surface.style==='classic-flat'?(dark?'night':'sea'):'lake'):f.kind
  // Approved wallpapers also place text over changing light and dark regions.
  // It adjusts only text backing, not the actual user's saved colors or veil.
  wallReadability?.dispose();materialReadability?.dispose();materialReadability=undefined
  wallReadability=pcAppearance.mountWallpaperReadability(wallScene.source,colors,!!src||f.kind==='gradient'||f.kind==='image'||colors.canvas!==pcAppearance.DEFAULT_PALETTES[theme].canvas||current.surface.tones[theme].strength>0,current.surface.style==='classic-flat','canvas')
  if((f.kind==='gradient'||f.kind==='image')&&current.surface.style==='sideglass'&&!f.solidControls)materialReadability=pcAppearance.mountMaterialReadability(wallScene.source,colors,dark,true)
  pcAppearance.applyMaterial(wallScene,root)
  pcAppearance.paint(wallScene)
  if(src){const img=new Image()
    img.onload=()=>{if(epoch!==wallEpoch)return;wallImage=img;delete root.dataset.imageError;refreshWall()}
    img.onerror=()=>{if(epoch!==wallEpoch)return;root.dataset.imageError='true';refreshWall();toast('背景图片无法读取，已显示可用底色。')}
    img.src=src
  }else{delete root.dataset.imageError;refreshWall()}
  markWallText()
}
window.addEventListener('resize',refreshWall)
systemAppearance.addEventListener('change',()=>{if((uiPreview?.mode??uiMode)==='system')applyTheme()})

function openAppearance(){
  const dialog=$('#appearance-dialog'),opener=document.activeElement
  // Draft preferences remain separate from saved appearance and from business
  // records and capture draft. Navigating presets cannot reset another preset.
  let mode=uiMode,surface=structuredClone(uiSurface),palettes=structuredClone(uiPalettes),theme=pcAppearance.resolveTheme(mode,systemAppearance.matches),image,activeKind,formEpoch=0,previewFrame=0,imageRevision=0,loading=false
  const label=(id,text,control)=>'<label for="'+id+'">'+text+control+'</label>'
  const options=(pairs,current)=>pairs.map(([value,name])=>'<option value="'+value+'" '+(value===current?'selected':'')+'>'+name+'</option>').join('')
  const colorFields=pcAppearance.PALETTE_FIELDS
  function form(){
    formEpoch++;imageRevision++;loading=false
    const p=palettes[theme]??pcAppearance.DEFAULT_PALETTES[theme],f=p.finish??pcAppearance.baseFinish,t=surface.tones[theme]
    image=f.image;activeKind=f.kind
    dialog.innerHTML='<form id="appearance-form"><div class="between"><h2 id="appearance-title">外观</h2><button type="button" id="appearance-cancel" class="pill">取消</button></div>'+
      '<small>两种界面材质使用同一业务界面。调整时实时预览，保存后仅记于当前手机浏览器，不随交接包同步。</small>'+
      label('appearance-style','界面主题','<select id="appearance-style">'+options([['sideglass','苹果液态玻璃'],['classic-flat','扁平卡片']],surface.style)+'</select>')+
      label('appearance-mode','颜色方案','<select id="appearance-mode">'+options([['white','珍珠白'],['black','深邃黑'],['system','跟随系统']],mode)+'</select>')+
      '<details id="appearance-colors"><summary>自定义颜色</summary><div class="appearance-colors">'+colorFields.map(([key,title])=>label('appearance-'+key,title,'<input type="color" id="appearance-'+key+'" value="'+p[key]+'">')).join('')+'</div></details>'+
      '<details id="appearance-background"><summary>背景设置</summary>'+label('appearance-background-kind','背景类型','<select id="appearance-background-kind">'+options([['pearl','默认背景'],['solid','纯色（使用界面底色）'],['gradient','渐变']],f.kind)+'<option value="current" disabled>当前自定义背景</option></select>')+
      '<button type="button" id="appearance-restore-background" class="wide">恢复默认背景</button><small>仅恢复当前预设底色和默认背景，保留其他颜色、色调与材质设置。</small>'+
      '<div id="appearance-gradient">'+label('appearance-stop','渐变结束色','<input type="color" id="appearance-stop" value="'+f.stop+'">')+label('appearance-angle','渐变角度','<input type="range" id="appearance-angle" min="0" max="'+pcAppearance.limits.angle+'" value="'+f.angle+'">')+'</div>'+
      label('appearance-file','选择本机 PNG/JPEG','<input type="file" id="appearance-file" accept="image/png,image/jpeg">')+'<small id="appearance-image-state">'+(image?'已选择本机背景图':'未使用本机图片')+'</small><button type="button" id="appearance-image-cancel" hidden>取消读取</button>'+
      '<div id="appearance-image">'+label('appearance-fit','图片铺设','<select id="appearance-fit">'+options([['cover','填充'],['contain','适应'],['tile','平铺']],f.fit)+'</select>')+'</div>'+
      '<div id="appearance-veil-row">'+label('appearance-veil','遮罩 <output for="appearance-veil">'+f.veil+'%</output>','<input type="range" id="appearance-veil" min="0" max="'+pcAppearance.limits.veil+'" value="'+f.veil+'">')+'</div></details>'+
      '<details id="appearance-tones"><summary>背景环境色调</summary>'+Object.entries(pcAppearance.TONE_LIMITS).map(([key,max])=>label('appearance-tone-'+key,({hue:'色相',saturation:'饱和度',lightness:'明度',strength:'色调强度'})[key]+' <output for="appearance-tone-'+key+'">'+t[key]+(key==='hue'?'°':'%')+'</output>','<input type="range" id="appearance-tone-'+key+'" min="0" max="'+max+'" value="'+t[key]+'">')).join('')+'</details>'+
      '<small>高级玻璃参数与桌面光学边缘渲染仍在电脑端设置。原件阅读内容不被背景替换。</small><p id="appearance-error" role="alert" hidden></p><div class="appearance-actions"><button type="button" id="appearance-reset">重置当前方案</button><button type="button" id="appearance-save" class="primary">保存外观</button></div></form>'
    updateFields()
  }
  function updateFields(){
    const select=$('#appearance-background-kind')
    const customPearl=activeKind==='pearl'&&$('#appearance-canvas').value!==pcAppearance.DEFAULT_PALETTES[theme].canvas
    select.querySelector('[value=current]').textContent=activeKind==='image'?'当前本机图片':'当前自定义底色'
    select.value=activeKind==='image'||customPearl?'current':activeKind
    $('#appearance-gradient').hidden=activeKind!=='gradient'
    $('#appearance-image').hidden=activeKind!=='image'
    $('#appearance-veil-row').hidden=!['gradient','image'].includes(activeKind)
    $('#appearance-image-state').textContent=loading?'正在读取本机图片…':activeKind==='image'?'已选择本机背景图 · 不上传':'未使用本机图片'
    $('#appearance-image-cancel').hidden=!loading
    $('#appearance-save').disabled=loading
  }
  function invalidateImageRead(){
    imageRevision++;loading=false;updateFields()
  }
  function draft(){
    const p=structuredClone(palettes[theme]??pcAppearance.DEFAULT_PALETTES[theme]), f={...(p.finish??pcAppearance.baseFinish)}
    for(const [key] of colorFields)p[key]=$('#appearance-'+key).value
    f.kind=activeKind;f.stop=$('#appearance-stop').value;f.angle=Number($('#appearance-angle').value);f.fit=$('#appearance-fit').value;f.veil=Number($('#appearance-veil').value)
    if(f.kind==='image'&&image)f.image=image;else delete f.image
    p.finish=f;palettes[theme]=p
    for(const key of Object.keys(pcAppearance.TONE_LIMITS))surface.tones[theme][key]=Number($('#appearance-tone-'+key).value)
    surface.style=$('#appearance-style').value
    updateFields()
  }
  function installBackground(next){
    palettes[theme]=next
    const f=next.finish??pcAppearance.baseFinish
    activeKind=f.kind;image=f.image
    $('#appearance-canvas').value=next.canvas
    $('#appearance-stop').value=f.stop;$('#appearance-angle').value=String(f.angle);$('#appearance-fit').value=f.fit
    $('#appearance-veil').value=String(f.veil);dialog.querySelector('output[for=appearance-veil]').textContent=f.veil+'%'
    updateFields()
  }
  function restoreBackground(){
    invalidateImageRead();draft()
    installBackground(pcAppearance.restoreDefaultBackgroundPalette(palettes[theme],theme));preview()
  }
  function clearPreview(){
    cancelAnimationFrame(previewFrame);previewFrame=0
    uiPreview=null;applyTheme()
  }
  function preview(){
    cancelAnimationFrame(previewFrame)
    const epoch=formEpoch
    previewFrame=requestAnimationFrame(()=>{
      previewFrame=0
      if(!dialog.open||epoch!==formEpoch)return
      draft()
      if(pcAppearance.paletteError(palettes[theme],theme))return
      uiPreview={mode,palettes:structuredClone(palettes),surface:structuredClone(surface)}
      applyTheme()
    })
  }
  function report(message){const el=$('#appearance-error');el.hidden=false;el.textContent=message}
  function persist(){
    if(loading)return
    draft()
    for(const [id,p] of Object.entries(palettes)){
      const error=pcAppearance.paletteError(p,id)
      if(error){clearPreview();return report((id==='white'?'珍珠白：':'深邃黑：')+error)}
    }
    const prev=[]
    try{
      for(const key of appearanceKeys)prev.push(localStorage.getItem(key))
      pcAppearance.writeThemePreference(mode)
      if(localStorage.getItem(appearanceKeys[0])!==mode||!pcAppearance.savePalettes(palettes)||JSON.stringify(stableAppearance(pcAppearance.readPalettes()))!==JSON.stringify(stableAppearance(palettes))||!pcAppearance.persistSurfaceAppearance(surface))throw Error('storage')
    }catch{
      for(let i=0;i<prev.length;i++)try{prev[i]===null?localStorage.removeItem(appearanceKeys[i]):localStorage.setItem(appearanceKeys[i],prev[i])}catch{}
      clearPreview();return report('暂时无法保存外观设置。原有外观和资料未被替换，请稍后重试。')
    }
    uiMode=mode;uiPalettes=palettes;uiSurface=surface
    clearPreview();dialog.close();toast('已保存本机外观')
  }
  form()
  dialog.onchange=async e=>{
    const field=e.target
    if(field.id==='appearance-mode'){
      const next=field.value
      invalidateImageRead();draft();mode=next;theme=pcAppearance.resolveTheme(mode,systemAppearance.matches);form();preview()
    }else if(field.id==='appearance-background-kind'){
      const next=field.value
      if(next==='pearl')restoreBackground()
      else if(['solid','gradient'].includes(next)){
        invalidateImageRead();draft();const p=palettes[theme]
        installBackground({...p,finish:pcAppearance.chooseBackgroundKind(p.finish??pcAppearance.baseFinish,next)});preview()
      }
    }else if(field.id==='appearance-file'&&field.files.length){
      const file=field.files[0];field.value=''
      invalidateImageRead();draft();const epoch=formEpoch,token=++imageRevision
      const previous=palettes[theme].finish??pcAppearance.baseFinish
      loading=true;updateFields()
      const current=()=>dialog.open&&epoch===formEpoch&&token===imageRevision
      try{
        const next=await pcAppearance.localBackground(file)
        if(current()){loading=false;const p=palettes[theme];installBackground({...p,finish:pcAppearance.chooseLocalImage(previous,next)});preview()}
      }catch{if(current()){loading=false;report('图片无法使用。请选择有效且不超过 8 MiB 的 PNG 或 JPEG。')}}
      finally{if(current()){loading=false;updateFields()}}
    }else {if(loading)invalidateImageRead();preview()}
  }
  dialog.oninput=e=>{
    if(e.target.type==='range'){const output=dialog.querySelector('output[for="'+e.target.id+'"]');if(output)output.textContent=e.target.value+(e.target.id.endsWith('hue')?'°':'%')}
    if(['range','color'].includes(e.target.type)){if(loading)invalidateImageRead();preview()}
  }
  dialog.onclick=e=>{
    const id=e.target.closest('button')?.id
    if(id==='appearance-save')persist()
    if(id==='appearance-restore-background')restoreBackground()
    if(id==='appearance-image-cancel')invalidateImageRead()
    if(id==='appearance-cancel')dialog.close()
    if(id==='appearance-reset'){const style=$('#appearance-style').value;delete palettes[theme];surface.tones[theme]=pcAppearance.neutralTone();surface.style=style;form();preview()}
  }
  dialog.onclose=()=>{clearPreview();formEpoch++;imageRevision++;loading=false;dialog.innerHTML='';dialog.onchange=null;dialog.oninput=null;dialog.onclick=null;opener?.focus({preventScroll:true})}
  dialog.showModal()
}


// “我的资源” is a view of the same local records as the reader and queue.
// Search, navigation and paging live only in this document. Persist references
// and explicitly named views, never another original or a desktop grant.
const resourceUI={query:{...resourceDefaults},view:'',columns:1,shown:[],
  scroll:0,selected:'',focus:'',detail:'',blocked:false}
const resourceOptions=(items,selected)=>items.map(([value,name])=>'<option value="'+esc(value)+'"'+
  (String(value)===String(selected)?' selected':'')+'>'+esc(name)+'</option>').join('')
const resourceShort=(value,length=110)=>value.length>length?value.slice(0,length)+'…':value
const resourceName=r=>resourceShort(r.name.trim().replace(/\s+/g,' '))
const resourceForm=r=>r.form==='copy'?'阅读副本 V'+r.v:r.form==='annotation'?'批注 · '+ver(r.v):'手机原件'
const resourceSource=r=>r.form==='copy'?'桌面带回':'手机保存'
const resourceDate=time=>time?new Date(time).toLocaleString('zh-CN',{year:'numeric',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}):'未记录'
const resourceGlyph=r=>icon(({annotation:'mark',link:'link',note:'note',pdf:'file',srt:'subtitle'})[r.kind])
const resourceSorts=[['added','最近添加'],['updated','最近更新'],['viewed','最近查看'],['title','名称排序']]
const resourceSections=[['all','全部资源'],['recent','最近使用'],['stars','我的收藏'],['group','我的集合'],['views','智能视图']]
const resourceStages=[['','全部状态'],['saved','手机已保存'],['received','桌面已收件'],['admitted','正式入库'],['historical','历史交接']]
const resourceBtn=(a,t,cl='')=>btn('resource-'+a,t,cl)
function resourceBrowser(){
  const ui=resourceUI,q=ui.query,section=ui.view?'views':q.section
  const groups=state.resources?.groups||[],views=state.resources?.views||[]
  const extra=section==='group'||section==='views'
  const saved=section==='group'?groups:views
  const selected=section==='group'?q.group:ui.view
  const filtered=q.form||q.kind||q.stage||q.days||q.tag||q.grouped
  return '<section class="panel mobile-library-peer resource-browser" aria-label="我的资源">'+
    '<div class="between resource-heading"><h1>我的资源</h1>'+
    btn('resource-layout',icon(ui.columns===1?'resources':'list'),'ib','aria-label="'+(ui.columns===1?'切换到双列':'切换到单列')+'"')+'</div>'+
    '<small>仅显示本机保存和已带回的内容。桌面其他资料不可见。</small>'+
    '<div class="resource-search"><input id="resource-search" type="search" maxlength="240" autocomplete="off" aria-label="搜索我的资源" aria-description="按名称、笔记、批注或标签搜索" placeholder="搜索本机资源" value="'+esc(q.q)+'">'+
    btn('resource-filter',icon('filter')+(filtered?'已筛选':'筛选'),'pill','aria-haspopup="dialog"')+'</div>'+
    '<div class="resource-pair"><select id="resource-section" aria-label="资源范围">'+resourceOptions(resourceSections,section)+'</select>'+
    '<select id="resource-sort" aria-label="排序方式">'+resourceOptions(q.section==='recent'?resourceSorts.slice(0,3):resourceSorts,q.sort)+'</select></div>'+
    (extra?'<div class="resource-extra">'+
      (saved.length?'<select id="resource-saved" aria-label="'+(section==='group'?'选择集合':'选择智能视图')+'">'+
        resourceOptions(saved.map(g=>[g.id,g.name]),selected)+'</select>'+resourceBtn('remove',section==='group'?'移除集合':'移除视图','link'):'')+
      (section==='group'?resourceBtn('new-group','新建集合','link'):'')+'</div>':'')+
    '<p id="resource-problem" class="notice" role="alert" hidden></p>'+
    '<div id="resource-range"></div><div id="resource-results"></div></section>'+
    '<dialog id="resource-dialog" class="panel" aria-labelledby="resource-dialog-title"></dialog>'
}
function resourceResults(){
  const ui=resourceUI,q=ui.query
  if(ui.blocked){resourceProblem('请先返回收集，处理未保存草稿。');return}
  // resourcePage already filters and sorts the same in-memory shelf. Slice
  // that order once, so returning to a re-sorted item keeps its own identity.
  const {items}=resourcePage(state,q,{limit:Number.MAX_SAFE_INTEGER})
  const anchor=ui.focus==='item'?items.findIndex(r=>r.key===ui.selected):-1
  const view=localWindow('resources',items,24,anchor)
  ui.shown=view.items
  $('#resource-range').innerHTML=localRange(view)
  let html='',source=''
  for(const [n,r] of ui.shown.entries()){
    if(q.grouped&&source!==resourceSource(r)){
      source=resourceSource(r)
      html+='<h2 class="resource-group">'+source+'</h2>'
    }
    const info=(r.form==='annotation'?resourceShort(r.parent,54):r.format)+' · '+resourceForm(r)
    const recent=q.section==='recent'||q.sort==='viewed'||q.sort==='updated'
    const meta=recent?resourceDate(resourceTime(r,q.sort)):r.old?'历史交接 · 保留在本机':r.form==='annotation'?'本机阅读批注':status(r.o)
    html+=btn('resource-open:'+n,'<span class="resource-glyph">'+resourceGlyph(r)+'</span><span class="resource-copy"><strong>'+
      esc(resourceName(r))+'</strong><small>'+esc(info)+'</small><small>'+esc(meta)+'</small></span>'+
      (r.star?'<span class="resource-star" aria-label="已收藏">'+icon('star')+'</span>':''),
      'resource-tile','aria-haspopup="dialog"'+(r.key===ui.selected?' data-selected="true"':''))
  }
  let empty=''
  if(!ui.shown.length){
    if(q.section==='group'&&!q.group)empty='<p>新建集合后，可从资源详情添加已有内容。</p>'
    else if(q.section==='stars')empty='<p>没有符合条件的收藏。可从资源详情收藏。</p>'
    else if(q.section==='recent')empty='<p>没有符合条件的时间记录。早期资料可能未记录时间。</p>'
    else if(!q.q&&!q.kind&&!q.form&&!q.stage&&!q.days&&!q.tag&&q.section==='all')
      empty='<p>这里还没有资料。可先保存文件、链接或笔记。</p>'+btn('collect','去收集','primary')
    else empty='<p>没有匹配项。试试其他条件，或从详情将资源加入集合。</p>'
    if(q.section!=='all'||q.q||q.form||q.kind||q.stage||q.days||q.tag)empty+=resourceBtn('clear','查看全部资源','link')
  }
  $('#resource-results').innerHTML='<div class="resource-list" data-columns="'+ui.columns+'">'+html+'</div>'+
    localFooter(view)+empty
}
function restoreResources(){
  const ui=resourceUI
  resourceResults()
  main.scrollTop=ui.scroll
  const n=ui.shown.findIndex(r=>r.key===ui.selected)
  const choice=ui.focus==='item'&&n>=0?'resource-open:'+n:ui.focus
  const opener=[...main.querySelectorAll('button[data-a],input,select')].find(e=>e.dataset.a===choice||e.id===choice)
  if(opener){
    opener.focus({preventScroll:true})
    const rect=opener.getBoundingClientRect(),box=main.getBoundingClientRect()
    if(rect.top<box.top||rect.bottom>box.bottom)opener.scrollIntoView({block:'nearest'})
  }else if(ui.focus)$('#resource-search').focus({preventScroll:true})
}
function refreshResources(focus='',reset=false){
  const ui=resourceUI
  ui.focus=focus;ui.scroll=reset?0:main.scrollTop
  if(reset){ui.selected='';localPages.resources=0}
  $('#resource-dialog')?.close()
  main.innerHTML=resourceBrowser()
  restoreResources()
  markWallText()
}
function resourceProblem(message){
  const el=$('#resource-dialog[open] [role="alert"]')||$('#resource-problem')
  if(!el)return toast(message)
  el.hidden=false;el.textContent=message
  el.scrollIntoView({block:'nearest'})
}
function resourceDialog(name,html,focus='',keep=false){
  const d=$('#resource-dialog'),scroll=keep?d.scrollTop:0
  d.innerHTML='<div class="between resource-heading"><h2 id="resource-dialog-title" tabindex="-1">'+esc(name)+'</h2>'+
    ib('resource-close','close','关闭')+'</div><p role="alert" class="notice" hidden></p>'+html
  d.oncancel=e=>{e.preventDefault();closeResourceDialog()}
  if(!d.open)d.showModal()
  d.scrollTop=scroll
  ;(focus&&d.querySelector(focus)||$('#resource-dialog-title')).focus({preventScroll:true})
}
function closeResourceDialog(){
  const ui=resourceUI
  ui.detail=''
  refreshResources(ui.focus)
}
function resourceFilters(info=''){
  const q=resourceUI.query
  const select=(name,label,pairs)=>'<label>'+label+'<select id="resource-'+name+'">'+resourceOptions(pairs,q[name])+'</select></label>'
  resourceDialog('筛选资源','<div class="resource-filter-fields" role="group" aria-label="筛选条件">'+(info?'<p>'+esc(info)+'</p>':'')+
    '<div class="resource-pair">'+select('kind','类型',[['','全部类型'],['pdf','PDF'],['srt','字幕'],['link','链接'],['note','笔记'],['annotation','批注']])+
    select('form','形态',[['','全部形态'],['source','手机原件'],['copy','阅读副本'],['annotation','阅读批注']])+'</div>'+
    '<div class="resource-pair">'+select('stage','交接状态',resourceStages)+
    select('days',q.sort==='viewed'?'查看时间':q.sort==='updated'?'更新时间':'添加时间',[[0,'不限时间'],[7,'近 7 天'],[30,'近 30 天'],[90,'近 90 天']])+'</div>'+
    '<label>标签<input id="resource-tag" maxlength="32" placeholder="输入完整标签" value="'+esc(q.tag)+'"></label>'+
    '<label class="resource-check"><input id="resource-grouped" type="checkbox"'+(q.grouped?' checked':'')+'>按来源归组</label>'+
    '<label>保存为智能视图（可选）<input id="resource-view-name" maxlength="32" autocomplete="off" placeholder="填写名称，保存当前搜索和筛选"></label>'+
    '<small>仅保存在本机，打开时重新匹配。不会复制资料或授予 AI 权限。</small>'+
    '</div><div class="resource-actions resource-filter-actions">'+resourceBtn('clear','重置')+resourceBtn('apply','应用筛选','primary')+'</div>')
}
function resourceDetail(focus='',keep=false){
  const r=localResources(state).find(x=>x.key===resourceUI.detail)
  ensure(r,'资源已不可用，请重新打开。')
  const groups=state.resources?.groups||[]
  const snippet=r.note||r.copy?.pins[0]?.quote||(['note','link'].includes(r.kind)?r.name:'')
  const showExcerpt=snippet&&snippet.trim().replace(/\s+/g,' ')!==resourceName(r)
  const origin=r.form==='annotation'?resourceShort(r.parent,180)+' · '+ver(r.v):r.i.name
  const where=r.form==='annotation'?' · '+(r.copy?at(r.copy.pins[r.cursor].locator):r.i.kind==='pdf'?'第 '+(r.cursor+1)+' 页':'第 '+(r.cursor+1)+' 条字幕'):''
  const stateText=r.old?'交接目标已更换或撤销。已有副本仍留在手机，当前桌面状态不能由旧回执确认。':
    r.form==='annotation'?'批注保留在手机。桌面“手机收件”不接收批注。':status(r.o)
  resourceDialog('资源详情',
    '<div class="resource-identity"><span class="resource-glyph">'+resourceGlyph(r)+'</span><div><strong>'+esc(resourceName(r))+
    '</strong><small>'+esc(resourceForm(r)+where)+'</small></div></div>'+
    (showExcerpt?'<p class="resource-excerpt">'+esc(resourceShort(snippet,240))+'</p>':'')+
    '<div class="resource-actions">'+btn('resource-star',icon('star')+(r.star?'已收藏':'收藏'),'','aria-pressed="'+r.star+'"')+
    resourceBtn('read',r.form==='annotation'?'打开批注位置':'全屏阅读','primary')+'</div>'+
    '<dl class="resource-facts"><dt>来源</dt><dd>'+esc(origin)+'</dd><dt>状态</dt><dd>'+esc(stateText)+'</dd>'+
    (r.copy?'<dt>固定版</dt><dd>V'+r.v+' · 已带回 '+r.copy.pins.length+' / '+r.copy.total+' 处</dd>':'')+
    '<dt>添加</dt><dd>'+resourceDate(r.added)+'</dd><dt>更新</dt><dd>'+resourceDate(r.updated)+'</dd>'+
    '<dt>查看</dt><dd>'+resourceDate(r.viewed)+'</dd></dl>'+
    '<small>阅读和整理不会授予 AI 权限。桌面授权信息未带回。</small>'+
    '<label>标签<input id="resource-tags" maxlength="160" placeholder="多个标签用逗号分隔" value="'+esc(r.tags.join('，'))+'"></label>'+
    resourceBtn('tags','保存标签','link')+'<h3>我的集合</h3>'+
    groups.map(g=>btn('resource-member:'+g.id,esc(g.name)+' · '+(g.members.includes(r.key)?'已加入':'加入'),'wide',
      'aria-pressed="'+g.members.includes(r.key)+'"')).join('')+
    resourceGroupInput(),focus,keep)
}
function resourceGroupInput(){
  return '<div class="resource-add"><input id="resource-group-name" aria-label="新集合名称" maxlength="32" autocomplete="off" placeholder="新集合名称">'+
    resourceBtn('create',resourceUI.detail?'创建并加入':'创建','pill')+'</div>'
}

// Refresh from the same v1 store before opening a local object. Never silently
// rebase a capture in another tab: its existing conflict/retry path owns that.
async function checkResourceRevision(){
  const next=await readState()
  if(next.seq===state.seq){resourceUI.blocked=false;return false}
  if(captureForm&&!captureForm.querySelector('#capture-draft-status').hidden){
    if(page==='resources'){
      $('#resource-dialog')?.close()
      $('#resource-results').replaceChildren()
      $('#resource-range').replaceChildren()
      resourceUI.shown=[];resourceUI.detail='';resourceUI.blocked=true
    }
    throw Error('另一窗口已更新资料。请先返回收集，核对并保存本页草稿。')
  }
  state=next
  const ui=resourceUI
  ui.blocked=false
  if(ui.query.group&&!state.resources?.groups.some(g=>g.id===ui.query.group)||
     ui.view&&!state.resources?.views.some(v=>v.id===ui.view)){
    ui.query={...resourceDefaults};ui.view='';localPages.resources=0
  }
  if(page==='resources'){
    ui.detail=''
    refreshResources(ui.focus)
    resourceProblem('另一窗口已更新资料，已刷新。请核对后再操作。')
  }
  return true
}
const uniqueResourceName=(name,list)=>{
  ensure(name&&!/[\u0000-\u001f\u007f-\u009f]/.test(name),'请输入有效名称。')
  ensure(!list.some(x=>x.name.normalize('NFKC').toLowerCase()===name.normalize('NFKC').toLowerCase()),'名称已使用，请换一个名称。')
}
function chooseResourceView(id){
  const view=state.resources?.views.find(x=>x.id===id)
  ensure(view,'尚未保存智能视图。')
  resourceUI.query={...resourceDefaults,...view.query};resourceUI.view=id
}
function changeResourceFilter(field){
  const ui=resourceUI,value=field.value
  if(field.id==='resource-section'){
    if(value==='views'){
      ui.focus='resource-section'
      if(!state.resources?.views.length){
        field.value=ui.query.section
        resourceFilters('还没有智能视图。选择条件并填写名称即可保存。')
        return
      }
      chooseResourceView(state.resources.views[0].id)
    }else{
      ui.view=''
      ui.query={...resourceDefaults,section:value,sort:value==='recent'?'viewed':'added',
        group:value==='group'?state.resources?.groups[0]?.id||'':''}
    }
  }else if(field.id==='resource-saved'){
    if(ui.view)chooseResourceView(value)
    else ui.query.group=value
  }else if(field.id==='resource-sort'){
    ui.query.sort=value;ui.view=''
  }else return
  refreshResources(field.id,true)
}
async function resourceAction(action,id){
  const ui=resourceUI,q=ui.query
  if(action==='close')return closeResourceDialog()
  if(action==='layout'){
    ui.columns=ui.columns===1?2:1
    return refreshResources('resource-layout')
  }
  if(action==='clear'){
    ui.view='';ui.query={...resourceDefaults}
    return refreshResources('resource-section',true)
  }
  if(action==='filter'){
    ui.focus='resource-filter'
    return resourceFilters()
  }
  if(action==='new-group'){
    ui.focus='resource-new-group';ui.detail=''
    return resourceDialog('新建集合',resourceGroupInput(),'#resource-group-name')
  }
  if(await checkResourceRevision())return
  if(action==='apply'){
    const next={...q,kind:$('#resource-kind').value,form:$('#resource-form').value,
      stage:$('#resource-stage').value,days:Number($('#resource-days').value),
      tag:$('#resource-tag').value.trim(),grouped:$('#resource-grouped').checked}
    const name=$('#resource-view-name').value.trim()
    let view=''
    if(name){
      ensure(next.section!=='group'||next.group,'请先新建一个集合。')
      view=uuid()
      await save(s=>{
        const {views}=resourceShelf(s)
        uniqueResourceName(name,views)
        views.push({id:view,name,query:{...next}})
      })
    }
    ui.query=next;ui.view=view
    return refreshResources('resource-filter',true)
  }
  if(action==='remove'){
    const view=!!ui.view,ref=view?ui.view:q.group
    ensure(view||!state.resources.views.some(x=>x.query.group===ref),'请先移除引用这个集合的智能视图。')
    if(!confirm(view?'移除这条智能视图？不会删除资料。':'移除这个集合？不会删除资料。'))return
    await save(s=>{
      const shelf=resourceShelf(s)
      if(view)shelf.views=shelf.views.filter(x=>x.id!==ref)
      else shelf.groups=shelf.groups.filter(g=>g.id!==ref)
    })
    ui.query={...resourceDefaults};ui.view=''
    return refreshResources('resource-section',true)
  }
  if(action==='open'){
    const r=ui.shown[Number(id)]
    ensure(r,'请重新选择资源。')
    ensure(await sha(raw(r.i))===r.i.sha256,'原件校验失败，请重新取得原件。')
    await save(s=>{resourceShelf(s).opened[r.key]=Date.now()})
    ui.selected=ui.detail=r.key;ui.focus='item'
    return resourceDetail()
  }
  const key=ui.detail
  if(action==='create'){
    const name=$('#resource-group-name').value.trim(),group=uuid()
    await save(s=>{
      const {groups}=resourceShelf(s)
      uniqueResourceName(name,groups)
      groups.push({id:group,name,members:key?[key]:[]})
    })
    if(key){
      const draft=$('#resource-tags').value
      resourceDetail('[data-a="resource-member:'+group+'"]',true)
      $('#resource-tags').value=draft
      return
    }
    ui.query={...resourceDefaults,section:'group',group};ui.view=''
    return refreshResources('resource-saved',true)
  }
  const r=localResources(state).find(x=>x.key===key)
  ensure(r,'这份资源已不可用。')
  if(action==='read'){
    const row=ui.shown.findIndex(item=>item.key===key)
    return startRead(r.o.id,r.k,r.v,null,'resource-open:'+row,r.cursor)
  }
  const tags=$('#resource-tags').value,groupName=$('#resource-group-name').value
  await save(s=>{
    const shelf=resourceShelf(s)
    if(action==='tags'){
      const labels=[...new Set(tags.split(/[,，、]/).map(t=>t.trim()).filter(Boolean))]
      ensure(labels.length<=8&&labels.every(t=>t.length<=32),'最多保存 8 个标签，每个不超过 32 字。')
      if(labels.length)shelf.labels[key]=labels
      else delete shelf.labels[key]
    }else{
      const refs=action==='star'?shelf.stars:action==='member'?shelf.groups.find(g=>g.id===id)?.members:null
      ensure(refs,'这个集合已不可用。')
      const n=refs.indexOf(key)
      if(n<0)refs.push(key)
      else refs.splice(n,1)
    }
  })
  resourceDetail('[data-a="resource-'+action+(id?':'+id:'')+'"]',true)
  if(action!=='tags')$('#resource-tags').value=tags
  $('#resource-group-name').value=groupName
}

function show(route,returning=false,focusAction=null){
  if(page==='resources'&&route!=='resources'){
    resourceUI.scroll=main.scrollTop
    if(resourceUI.detail)resourceUI.focus='item'
    $('#resource-dialog')?.close()
    resourceUI.shown=[];resourceUI.detail=''
  }
  const origin=returning&&page==='reader'&&route===back?readerOrigin:null
  if(!returning&&route!==page&&route!=='reader'){
    if(['search','device','queue'].includes(route)){
      const origin=page==='reader'?back:page
      if(secondaryHistory.at(-1)===route)secondaryHistory.pop()
      else if(origin!==route)secondaryHistory.push(origin)
    }else secondaryHistory=[]
  }
  if(page==='reader'&&route!=='reader'){dispose();readerOrigin=null}
  document.body.dataset.page=route
  page=route
  const mark='<img class="aaos-brand-mark" src="'+asset('brand-glass.png')+'" alt="星环知识系统" width="1772" height="557">'
  $('header').innerHTML=(['reader','device','queue','search'].includes(route)?ib('back','back','返回'):'')+
    btn('home',mark,'brand','style="flex:1 1 0;min-width:0;max-width:192px"')+
    '<div class="tools">'+(['home','search','resources'].includes(route)?'':ib('search','search','搜索'))+btn('theme',icon('palette'),'ib','aria-label="外观设置" aria-haspopup="dialog" aria-controls="appearance-dialog"')+(['home','queue','device'].includes(route)?'':ib('device','pc','桌面交接'))+'</div>'
  applyTheme()
  $('nav').innerHTML=[['home','工作台','home'],['resources','我的资源','resources'],['learn','资料库','book'],['collect','收集','tray']].map(([k,t,s])=>
    btn(k,icon(s)+t,'',k===({reader:'learn',queue:'collect'}[page]||page)?'aria-current="page"':'')).join('')
  main.innerHTML=({home,resources:resourceBrowser,collect:collectPage,learn,queue,search:()=>learn(true),reader:reading,device:devicePage})[page]()
  if(route==='collect')restoreCaptureForm()
  captureDraftChanged()
  markWallText()
  if(route==='reader'){
    const {entries,cursor}=reader
    if(entries){
      $('[data-a="prev"]').disabled=cursor===0
      $('[data-a="next"]').disabled=cursor===entries.length-1
    }
    paintPdf()
  }
  if(route==='search'){ $('#query').value=searchQuery; renderSearchResults(); if(!origin)$('#query').focus() }
  if(route==='device'&&assets)$('#offline').textContent='单文件离线版。请保留原文件及浏览器数据。'
  else if(route==='device'&&'caches' in window)caches.match('/').then(v=>{if($('#offline'))$('#offline').textContent=v?'已找到本机应用缓存。':'应用尚未缓存，请保持页面打开。'})
  main.scrollTo(0,origin?.scroll??0)
  window.scrollTo(0,origin?.y??0)
  if(route==='resources'){restoreResources();return}
  if(route==='reader'){
    const control=focusAction==='versions'?$('#versions'):focusAction&&(
      $('.controls [data-a="'+focusAction+'"]:enabled')||$('.controls button:enabled'))
    ;(control||$('.reader-title')).focus({preventScroll:true})
  }else if(origin){
    const opener=[...main.querySelectorAll('[data-a]')].find(el=>el.dataset.a===origin.action)
    ;(opener||$('header [data-a="back"]')||$('header .brand')).focus({preventScroll:true})
  }
}
function download(data,name){
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([data],{type:'application/octet-stream'}))
  a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),60000)
}
async function act(action){
  const [a,id,k,v]=action.split(':')
  if(annotationDirty()&&['back','home','search','device','learn','resources','collect'].includes(a)&&!confirm('这段批注还没保存。放弃修改并离开？'))return
  if(a==='back'){
    const route=page==='reader'?back:secondaryHistory.pop()||'home'
    if(route==='resources')await checkResourceRevision()
    return show(route,true)
  }
  if(a==='local-page')return turnLocalPage(id,Number(k))
  if(a==='local-top')return focusLocalPage(id,true)
  if(a==='theme')return openAppearance()
  if(a==='resources'){
    await checkResourceRevision()
    return show('resources')
  }
  if(a.startsWith('resource-')&&page==='resources')return resourceAction(a.slice(9),id)
  if(a==='clear-capture-files'){
    captureFiles=[];captureForm.querySelector('#files').value='';captureDraftChanged()
    captureForm.querySelector('#files').focus({preventScroll:true});return
  }
  if(a==='capture'){
    const form=captureForm,files=[...captureFiles],url=form.querySelector('#url').value.trim(),note=form.querySelector('#note').value.trim()
    const controls=[...form.elements].filter(e=>!e.disabled),focused=document.activeElement
    const problem=form.querySelector('[role="alert"]')
    clearTimeout(toastTimer);$('#toast').textContent=''
    problem.hidden=true;problem.textContent=''
    const explain=message=>{
      problem.hidden=false
      problem.textContent=message
      problem.scrollIntoView({block:'nearest'})
    }
    controls.forEach(e=>e.disabled=true)
    try{
      const op=await collect(files,url,note)
      op.savedAt=Date.now()
      await save(s=>s.ops.unshift(op))
      // Success is the persistent transaction, not merely opening another page.
      form.reset();captureForm=null;captureFiles=[];captureDraftChanged()
      localPages.queue=0;show('queue');toast('手机已保存')
    }catch(error){
      if(!(error instanceof StateChanged))return explain(actionError(error))
      // Only a new capture can rebase. Keep the form and File objects in
      // memory, never replay an approval, a target change or a stale edit.
      let latest
      try{latest=await readState()}catch{
        explain('未能重新读取队列。草稿仍在本页，请稍后再保存。');return
      }
      const targetChanged=!!(state.target||latest.target)&&!same(state.target,latest.target)
      state=latest
      form.querySelector('[data-a="queue"]').innerHTML='队列 · '+waiting()+arrow
      explain(targetChanged?'收件目标已变更。草稿仍在本页，请再次点“保存到手机”，导出前核对目标。'
        :'另一个窗口已保存新内容。草稿仍在本页，请再次点“保存到手机”。')
    }finally{
      controls.forEach(e=>e.disabled=false)
      if(form.isConnected&&focused?.isConnected)focused.focus({preventScroll:true})
    }
    return
  }
  if(a==='import')return $('#exchange').click()
  if(a==='export'){
    if(!state.target){show('device');toast('草稿已保留。请先导入工作区文件。');return}
    const body=await save(s=>prepare(opBy(id,s),s.target))
    download(body,id+'.aaoshandoff');show('queue');return
  }
  if(a==='reconcile-request'){
    const request=reconciliationRequest(state.target,opBy(id))
    download(JSON.stringify(request),id+'-reconcile.aaoshandoff')
    toast('已请求下载核查文件。请核对保存位置，未发送原件。');return
  }
  if(a==='resend'){
    if(!confirm('为当前收件箱建立一份重送草稿？它仍留在手机，需另行导出并送到桌面。'))return
    await save(s=>resendMissingCapture(s,id))
    localPages.queue=0;show('queue');toast('已创建重送草稿，尚未送出。');return
  }
  if(a==='redraft'){
    if(!confirm('只移动尚未导出的手机草稿，不会发送。继续？'))return
    await save(s=>moveUnsentDraft(opBy(id,s),s.target))
    show('queue');return
  }
  if(a==='original'){
    const i=opBy(reader.id).items[reader.k]
    download(raw(i),i.name);return
  }
  if(a==='read')return startRead(id,Number(k),Number(v),null,action)
  if(a==='resume'){
    const m=state.mark
    const issue=m?markState(m):'还没有保存的阅读位置。'
    ensure(!issue,issue)
    return startRead(m.id,m.k,m.v,m,action)
  }
  if(a==='prev'||a==='next'){
    const cursor=reader.cursor+(a==='prev'?-1:1)
    const entry=reader.entries[cursor]
    if(!entry)return
    if(annotationDirty()&&!confirm('这段批注还没保存。放弃修改并切换位置？'))return
    reader.cursor=cursor
    reader.note=state.notes?.[entry.place?.anchor_id||[reader.id,reader.k,reader.v,cursor].join('-')]||''
    show('reader',false,a);return
  }
  if(a==='bookmark')return bookmark()
  show(a)
}
async function run(fn){
  if(busy)return
  busy=true
  try{await fn()}catch(e){
    if(page==='resources')resourceProblem(actionError(e))
    else toast(actionError(e))
  }finally{busy=false}
}
document.addEventListener('click',e=>{
  const button=e.target.closest('[data-a]')
  if(button)run(()=>act(button.dataset.a))
})
function renderSearchResults(){
  const q=searchQuery.toLowerCase().trim()
  const found=rows().filter(({i})=>(i.name+' '+(['note','link'].includes(i.kind)?text(i):'')).toLowerCase().includes(q))
  $('#results').innerHTML=q&&!found.length?'<p class="pad">没有匹配的本机资料。</p>':libraryRows(found,true)
}
document.addEventListener('input',e=>{
  if(e.target.id==='annotation')captureDraftChanged()
  if(e.target.id==='query'){searchQuery=e.target.value;localPages.search=0;renderSearchResults()}
  if(e.target.id==='resource-search'){
    resourceUI.query.q=e.target.value
    localPages.resources=0;resourceUI.selected='';resourceUI.focus='resource-search'
    resourceResults()
  }
  if((e.target.id==='url'||e.target.id==='note')&&e.target.form===captureForm)captureDraftChanged()
})
document.addEventListener('cancel',e=>{
  if(e.target.id==='files'&&e.target.form===captureForm)captureDraftChanged()
},true)
document.addEventListener('submit',e=>e.preventDefault())
document.addEventListener('change',e=>{
  const field=e.target
  if(page==='resources'&&['resource-section','resource-sort','resource-saved'].includes(field.id))changeResourceFilter(field)
  if(field.dataset.range)run(()=>turnLocalPage(field.dataset.range,Number(field.value)))
  if(field.id==='files'&&field.form===captureForm){
    // An empty chooser result must not silently discard existing selected File
    // objects. The actual clear button explicitly releases both the input and
    // our temporary File references. We never synthesize a native FileList.
    if(field.files.length)captureFiles=[...field.files]
    captureDraftChanged()
  }
  if(field.id==='versions')run(async()=>{
    const version=Number(field.value)
    field.value=String(reader.v)
    if(annotationDirty()&&!confirm('批注还没保存。放弃并切换版本？'))return
    await startRead(reader.id,reader.k,version)
  })
  if(field.id==='exchange')run(async()=>{
    const file=field.files[0]
    field.value=''
    if(!file)return
    ensure(file.size<=2*1024*1024,'回传文件过大。请选择回执或阅读副本。')
    const data=JSON.parse(await file.text())
    const msg=await save(s=>receiveLocal(s,data))
    const source=data?.admission?.receipt||data?.receipt||data
    const op=state.ops.findIndex(item=>item.id===source?.operation_id)
    if(op>=0)localPages.queue=Math.floor(op/batchPageSize)
    show('queue');toast(state.ops[op]?.progress?'独立示例 · '+msg:msg)
    if(op>=0){
      const batch=main.querySelectorAll('[data-batch]')[op%batchPageSize]
      batch?.focus({preventScroll:true})
      const rect=batch?.getBoundingClientRect(),bounds=main.getBoundingClientRect()
      if(rect&&(rect.top<bounds.top||rect.bottom>bounds.bottom))batch.scrollIntoView({block:'start'})
    }
  })
})
document.addEventListener('visibilitychange',()=>{
  if(document.visibilityState==='visible'&&page==='resources')run(checkResourceRevision)
})
if(!assets&&'serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>toast('应用离线缓存失败。请在本机安全环境重试。'))
try{state=await open();if(state.seq===0)state={...state,theme:'light'};show('home')}catch{main.textContent='无法打开本机存储。请检查浏览器权限与可用空间，再重新打开。'}
