import {open,commit,collect,same,uuid,text,raw,cues,prepare,receive,sha,bytes,ensure,deliveryState,moveUnsentDraft,resendMissingCapture,reconciliationRequest} from './exchange.js'
const assets=globalThis.AAOS_BUNDLE
const asset=key=>assets?.[key]||'/'+key
const $=q=>document.querySelector(q)
const main=$('main')
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const icons={
 home:'M3 10L12 3L21 10V20H15V14H9V20H3Z',
 book:'M12 6Q7 3 2 5V19Q7 17 12 20Q17 17 22 19V5Q17 3 12 6V20',
 add:'M5 12H19M12 5V19',
 tray:'M3 14L6 4H18L21 14V20H3ZM3 14H8L10 16H14L16 14H21',
 search:'M16 16L21 21M18 10.5A7.5 7.5 0 1 1 3 10.5A7.5 7.5 0 1 1 18 10.5',
 sun:'M16 12A4 4 0 1 1 8 12A4 4 0 1 1 16 12M12 2V4M12 20V22M2 12H4M20 12H22M5 5L6 6M18 18L19 19M5 19L6 18M18 6L19 5',
 pc:'M3 4H21V17H3ZM12 17V21M8 21H16',
 arrow:'M4 12H20M14 6L20 12L14 18',
 back:'M20 12H4M10 6L4 12L10 18',
 mark:'M6 4H18V21L12 17L6 21Z',
 more:'M10 6L16 12L10 18', file:'M5 3H14L19 8V21H5ZM14 3V9H19M9 13H15M9 17H13',
 send:'M12 16V3M6 9L12 3L18 9M4 15V21H20V15'
}
const icon=k=>'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+icons[k]+'"/></svg>'
const btn=(a,t,cl='',attrs='')=>'<button type="button" data-a="'+a+'" class="'+cl+'" '+attrs+'>'+t+'</button>'
const ib=(a,k,title)=>btn(a,icon(k),'ib','aria-label="'+title+'"')
const arrow=icon('more')
const label=i=>({pdf:'PDF',srt:'字幕',note:'笔记',link:'链接'}[i.kind])
const art=i=>({pdf:'arch',srt:'wave',note:'leaf',link:'city'}[i.kind])
const title=i=>i.kind==='link'?text(i):i.kind==='note'?text(i).slice(0,42):i.name.replace(/\.[^.]+$/,'')
const clock=ms=>[Math.floor(ms/3600000),Math.floor(ms/60000)%60,Math.floor(ms/1000)%60].map(x=>String(x).padStart(2,'0')).join(':')+'.'+String(ms%1000).padStart(3,'0')
const at=l=>l.type==='time'?'第 '+(l.cue_index+1)+' 条字幕 · '+clock(l.start_ms):l.path?'第 '+l.path[0].slice(5)+' 页 · 行 '+l.path[1].slice(5):'第 '+l.page+' 页'
let state,page='home',reader,toastTimer,busy=false,back='home',renderId=0,searchQuery='',secondaryHistory=[]
function toast(msg){
  clearTimeout(toastTimer);$('#toast').textContent=msg
  toastTimer=setTimeout(()=>$('#toast').textContent='',4800)
}
async function save(fn){
  const next=structuredClone(state)
  const value=await fn(next)
  state=await commit(next)
  return value
}
const opBy=(id,s=state)=>s.ops.find(o=>o.id===id)
const rows=()=>state.ops.flatMap(o=>o.items.map((i,k)=>({o,i,k})))
const waiting=()=>state.ops.filter(o=>deliveryState(state.target,o)==='pending').length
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
  if(o.choice)return '桌面曾确认此续点'
  return o.sources?'正式入库':o.ack?(o.progress?'续点待选择':'桌面收件箱已收到'):o.digest?'待发 · 等待回执':'手机已保存 · 待发'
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
  if(!copy)return '上次阅读的固定版本未下载，请从桌面带回同一版。'
  const pin=copy.pins[m.cursor]
  return pin&&pin.place.anchor_id===m.anchor&&JSON.stringify(pin.locator)===JSON.stringify(m.locator)?'':'上次阅读的位置已不可定位，请核对同一版。'
}
function home(){
  const m=state.mark,o=m&&opBy(m.id),i=o?.items[m.k]
  const issue=m&&markState(m),valid=m&&!issue
  const all=rows(),has=all.length,recent=all.filter(x=>x.o.seen?.[x.k])
  const now=new Date(),hour=now.getHours(),greeting=hour<6?'凌晨好':hour<12?'上午好':hour<18?'下午好':'晚上好'
  const today=new Intl.DateTimeFormat('zh-CN',{month:'long',day:'numeric',weekday:'long'}).format(now)
  const recentCards=has?'<div class="cards">'+(recent.length?recent:all).sort((a,b)=>(b.o.seen?.[b.k]||0)-(a.o.seen?.[a.k]||0)).slice(0,2).map(({i,o,k})=>btn(readAction(o,k,o.last?.[k]),`<img alt="" src="${asset(art(i)+'.webp')}"><span class="chip">${label(i)}</span><strong>${esc(title(i))}</strong><small>${ver(o.last?.[k]??versions(o,k)[0]?.version)}</small>`,'card','style="display:grid;grid-template-columns:minmax(0,1fr);grid-template-rows:auto 1fr auto;gap:0;align-items:start"')).join('')+'</div>':''
  const continuation=valid?`<div class="home-continuation"><div class="home-resume-text"><div class="kicker">${icon('mark')}上次读到</div><strong>${esc(title(i))}</strong><small>${esc(location(m))}</small></div>${btn('resume','继续阅读'+icon('arrow'),'primary')}</div>`:
    issue?`<div class="home-continuation"><div class="home-resume-text"><strong>阅读位置待核对</strong><small>${esc(issue)}</small></div>${btn(has?'learn':'collect',has?'打开资料库':'收资料','link')}</div>`:
    has?`<div class="home-continuation"><div class="home-resume-text"><strong>尚未保存阅读位置</strong><small>本机已留存 ${has} 份资料。</small></div>${btn('learn','打开资料库','link')}</div>`:
    '<div class="home-continuation home-empty-recent">'+icon('book')+'<div><strong>收下第一份资料</strong><small>尚无阅读记录，文件、链接、笔记或经验均可在本机保留。</small></div></div>'
  return `<section class="home-orbit-intro" aria-label="工作台搜索与导入">
      <p class="home-greeting">${esc(greeting)} · ${esc(today)}</p>
      <h1>今天想探索什么？</h1>
      <div class="home-command" role="group" aria-label="搜索或导入资料">
        ${btn('search',icon('search')+'<span>搜索本机知识与资料</span>','home-search','aria-label="搜索本机资料"')}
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
      ${btn('queue',icon('tray')+'<span>收件队列<small>'+(waiting()?waiting()+' 项待发':'暂无待发内容')+'</small></span>'+arrow,'row')}
      ${btn('import',icon('file')+'<span>导入交接文件<small>工作区、回执或阅读副本</small></span>'+arrow,'row')}
    </section>`
}
function learn(search=false){
  const notes=state.ops.filter(o=>o.progress?.note)
  return '<section class="panel mobile-library-peer"><h1>'+(search?'搜索资料':'资料库')+'</h1>'+
    (search?'<input id="query" type="search" placeholder="搜索本机文件名、链接和笔记" aria-label="搜索本机资料">':
     (state.mark?(markState(state.mark)?'<p>'+esc(markState(state.mark))+'</p>':btn('resume',icon('mark')+'<span>继续阅读<small>'+esc(location(state.mark))+'</small></span>'+arrow,'row library-resume')):'')+heading('本机资料'))+
    '<div id="results" class="mobile-library-results">'+(rows().map(row).join('')||'<div class="pad">还没有资料。'+btn('collect','收资料','link')+'</div>')+'</div>'+
    (!search&&notes.length?heading('批注与作答')+notes.map(o=>`<article><small>${esc(o.title)} · V${o.progress.pin.version}</small><p>${esc(o.progress.note)}</p><small>${esc(at(o.progress.pin.locator))} · ${status(o)}</small></article>`).join(''):'')+'</section>'
}
function collectPage(){
  return `<form id="capture"><div class="between capture-heading"><h1>收集</h1>${btn('queue','队列 · '+waiting()+arrow,'pill')}</div>
    <label class="picker">${icon('add')}<b>选择本地文件</b><small>文本 PDF 或 SRT 字幕 · 共 8 MiB 以内</small><input type="file" multiple accept=".pdf,.srt" id="files"></label>
    <div id="chosen"></div>
    <label>网页链接<input type="url" id="url" placeholder="https://" autocomplete="off"></label>
    <label>笔记、灵感与经验<textarea id="note" rows="3" placeholder="记录想法、心得或工作经验"></textarea></label>
    ${btn('capture','保存到手机','primary wide')}
  </form><p>无需配对。链接只保存地址，资料不会自动交给 AI。</p>
  <details><summary>哪些内容要在桌面处理</summary><p>扫描件和照片需在桌面识别，无字幕媒体需转写。请先核对结果，再用于学习。</p></details>
  ${btn('import','导入桌面交接文件'+arrow,'link')}`
}
function queue(){
  return `<div class="between"><h1>收件队列</h1>${device()}</div>
  <p>文件需手动送到桌面，带回回执后才算收到。</p>${btn('import',icon('file')+'导入交接文件','wide')}
  ${state.ops.map(o=>{
    const d=o.ack?.desktop
    const delivery=deliveryState(state.target,o)
    const already=state.ops.some(x=>x.replayOf===o.id)
    const conflict=!stale(o)&&!o.choice&&d&&d.status&&(d.status==='desktop_only'||d.place&&d.place.anchor_id!==o.progress?.pin.place.anchor_id)
    return `<article><div class="between"><b class="flag">${status(o)}</b><small>${o.progress?'学习进度':o.items.length+' 项'}</small></div>
      ${o.items.map((i,k)=>row({o,i,k})).join('')}
      ${o.progress?'<h3>'+esc(o.title)+'</h3><small>手机 · '+esc(at(o.progress.pin.locator))+' · V'+o.progress.pin.version+'</small><p>'+esc(o.progress.note)+'</p>':''}
      ${!stale(o)&&o.choice?'<small>来自桌面的选择回件。当前状态若有变化，请在桌面核对。</small>':''}
      ${conflict?'<div class="notice"><b>有两处续点</b><p>桌面 · '+(d.locator?esc(at(d.locator)):'另一处位置')+'</p><small>已保留两条。请在桌面选择工作台续点。</small></div>':''}
      ${o.copies.length?'<small>已留存阅读副本，原件仍可打开。</small>':o.sources?'<small>可读原件，解析和核对请在桌面进行。</small>':o.ack&&!stale(o)&&!o.progress?'<small>待桌面核对，尚未入库。</small>':''}
      ${stale(o)?'<p>工作区已更换或交接已撤销。手机原件和批注保留，不自动重发旧包。</p>'+
        (state.target&&!o.progress&&delivery==='retired_draft'?btn('redraft:'+o.id,'把未导出的草稿移到当前工作区','link'):'')+
        (delivery==='historical'||delivery==='unconfirmed'?'<small>请先在当前桌面收件箱核对，不能由旧回执或连接状态判断当前库。</small>'+
          (!o.progress&&state.target?.workspace_id===o.target.workspace_id?btn('reconcile-request:'+o.id,'导出核查请求','link'):''):'')+
        (delivery==='reconciled_absent'?(already?'<small>已有后续重送草稿，请在那里核对。</small>':
          o.items.every(i=>i.content_base64)?btn('resend:'+o.id,'为当前收件箱创建重送草稿','link'):'<small>手机原件不可用，请重新取回原件。</small>'):'')+
        (delivery==='reconciled_present'?'<small>已复核当前收件记录，不代表已核对或正式入库。</small>':''):
        delivery==='pending'?btn('export:'+o.id,icon('send')+(!state.target?'先导入工作区文件':o.digest?'再次导出同一包':'导出交接包'),'wide'):''}
      <details><summary>交接记录</summary><small>操作 ID · ${o.id}</small><small>回执 · ${esc(o.ack?.receipt_id||'尚未带回')}</small></details>
    </article>`
  }).join('')||'<p>暂无收件。</p>'}${btn('collect','再收一份'+icon('add'),'link')}`
}
function devicePage(){
  const t=state.target
  return '<h1>桌面交接</h1><article><b>'+icon('pc')+' 当前未直连</b><p>桌面开关机状态未知。可阅读手机副本、收资料、保留待发内容。</p><small>'+
   (t?'已记住工作区':'尚未指定工作区')+'</small>'+(t?'<details><summary>工作区详情</summary><small>工作区标识 · '+esc(t.workspace_id)+'<br>恢复代次 · '+esc(t.restore_epoch)+'</small></details>':'')+'</article>'+
   heading('通过文件交接')+'<ol><li>在桌面导出工作区文件，带到手机。</li><li>从队列导出交接包，手动复制到桌面。</li><li>桌面确认后，导入回执或指定版本。</li></ol>'+
   btn('import','导入交接文件','primary wide')+btn('queue','打开收件队列'+arrow,'wide')+
   '<p>只导入来自自己桌面的文件。没有加密或签名，请妥善保管。撤销后不会远程删除已有副本。</p><small id="offline"></small>'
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
async function startRead(id,k,v,mark=null){
  const o=opBy(id),i=o?.items[k]
  ensure(i?.content_base64,'原件未下载，请从手机重新选择。')
  ensure(await sha(raw(i))===i.sha256&&(!mark||mark.sha===i.sha256),'原件校验失败。请重新取得原件。')
  const copy=versions(o,k).find(c=>c.version===v)
  ensure(!v||copy,'固定版本未下载，请在桌面导出该版。')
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
  const cursor=mark?.cursor||0
  const entry=entries?.[cursor]
  if(mark)ensure(entry&&mark.anchor===entry.place?.anchor_id&&JSON.stringify(mark.locator)===JSON.stringify(entry.locator),'保存的页段已不可定位。请带回同一版。')
  await save(s=>{const x=opBy(id,s);x.seen={...x.seen,[k]:Date.now()};x.last={...x.last,[k]:v}})
  reader={id,k,v,cursor,entries,copy,fallback,note:mark?.note??state.notes?.[entry?.place?.anchor_id||[id,k,v,cursor].join('-')]??''}
  if(page!=='reader')back=page
  show('reader')
}
function reading(){
  const {id,k,v,entries,cursor,copy,fallback,note}=reader
  const o=opBy(id),i=o.items[k],entry=entries?.[cursor],l=entry?.locator
  const options=[...versions(o,k).map(c=>c.version),0]
  const list=options.map(n=>'<option value="'+n+'" '+(n===v?'selected':'')+'>'+ver(n)+(n&&n!==options[0]?' · 旧版':'')+'</option>').join('')
  return `<div class="between"><small>${label(i)} · 本机可读</small>${options.length>1?'<select aria-label="选择版本" id="versions">'+list+'</select>':'<small class="reader-version-static">'+ver(v)+'</small>'}</div>
    <h1 class="reader-title">${esc(title(i))}</h1>
    ${v&&v!==options[0]?'<div class="notice">正在读 V'+v+'，已留存 V'+options[0]+'。不会自动跳转。</div>':''}
    ${fallback?'<p class="notice">'+fallback+'</p>':''}
    ${entry?'<div class="between controls">'+ib('prev','back','上一处')+'<b>'+esc(at(l))+'</b>'+ib('next','arrow','下一处')+'</div>':''}
    ${pdf?'<canvas aria-label="PDF 原件"></canvas><small id="pdfStatus"></small>':''}
    ${i.kind==='srt'&&entry?'<div class="subtitle"><small>'+clock(l.start_ms)+' – '+clock(l.end_ms)+'</small><blockquote>'+esc(entry.quote)+'</blockquote><small>第 '+(cursor+1)+' / '+entries.length+' 处</small></div>':''}
    ${entry&&v&&i.kind==='pdf'?'<blockquote>'+esc(entry.quote)+'</blockquote>':''}
    ${!entry&&i.kind!=='pdf'?'<article class="original">'+esc(text(i))+'</article>':''}
    ${copy&&copy.total>entries.length?'<p>已带回前 '+entries.length+' 处。可从桌面导出同版本的后续位置，或在桌面打开。</p>':''}
    ${entry?`<label>批注或作答<textarea rows="2" id="annotation" placeholder="写下你对这一处的理解">${esc(note)}</textarea></label>
      ${btn('bookmark',icon('mark')+'读到这里','primary wide')}
      <small>${v&&!stale(o)?'保存到手机，续点和批注由你手动送出。':'只保存在手机。同步精确续点需带回有效的桌面版本。'}</small>`:''}
    <details><summary>来源、纠错与 AI 使用</summary><p>${esc(i.name)} · ${ver(v)}</p><small>原件 SHA-256 · ${i.sha256}</small>
    ${o.sources?'<small>资料 ID · '+esc(o.sources[k].source_id)+'</small>':''}
    ${v?'<small>解析 · '+esc(l.job_id)+' / '+l.attempt+'<br>结果 · '+l.result_sha256+'<br>锚 · '+esc(entry.place.anchor_id)+'</small>':''}
    <p>核对与纠错状态未带回。收集没有授予 AI 权限。请在桌面查看授权、研究证据和学习成果。</p></details>
    ${btn('original','另存原件','link')}`
}
async function paintPdf(){
  const token=++renderId,canvas=$('canvas')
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
    s.notes={...s.notes,[key]:note}
    if(v&&!stale(o)){
      const progress={pin,note}
      if(!s.ops.some(x=>same(x.target,o.target)&&JSON.stringify(x.progress)===JSON.stringify(progress)))
        s.ops.unshift({id:uuid(),items:[],progress,title:title(o.items[k]),copies:[],target:o.target})
    }
  })
  show('home');toast('已保存到手机')
}
function applyTheme(){
  document.documentElement.dataset.theme=state.theme
  $('meta[name="theme-color"]').content=state.theme==='dark'?'#0b1728':'#dcebf8'
  $('header .aaos-brand-mark').style.filter=state.theme==='dark'?'brightness(0) invert(1)':'brightness(0)'
}
function show(route,returning=false){
  if(!returning&&route!==page&&route!=='reader'){
    if(['search','device','queue'].includes(route)){
      const origin=page==='reader'?back:page
      if(secondaryHistory.at(-1)===route)secondaryHistory.pop()
      else if(origin!==route)secondaryHistory.push(origin)
    }else secondaryHistory=[]
  }
  if(page==='reader'&&route!=='reader')dispose()
  document.body.dataset.page=route
  page=route
  const mark='<img class="aaos-brand-mark" src="'+asset('brand.svg')+'" alt="星环知识系统" width="592" height="174" style="display:block;width:100%;height:auto;object-fit:contain;background:none;border-radius:0;padding:0">'
  $('header').innerHTML=(['reader','device','queue','search'].includes(route)?ib('back','back','返回'):'')+
    btn('home',mark,'brand','style="flex:1 1 0;min-width:0;max-width:192px"')+
    '<div class="tools">'+(['home','search'].includes(route)?'':ib('search','search','搜索'))+ib('theme','sun','切换主题')+(['home','queue','device'].includes(route)?'':ib('device','pc','桌面交接'))+'</div>'
  applyTheme()
  $('nav').innerHTML=[['home','工作台','home'],['learn','资料库','book'],['collect','收集','tray']].map(([k,t,s])=>
    btn(k,icon(s)+t,'',k===({reader:'learn',queue:'collect'}[page]||page)?'aria-current="page"':'')).join('')
  main.innerHTML=({home,collect:collectPage,learn,queue,search:()=>learn(true),reader:reading,device:devicePage})[page]()
  if(route==='reader'){
    const {entries,cursor}=reader
    if(entries){
      $('[data-a="prev"]').disabled=cursor===0
      $('[data-a="next"]').disabled=cursor===entries.length-1
    }
    paintPdf()
  }
  if(route==='search'){ $('#query').value=searchQuery; renderSearchResults(); $('#query').focus() }
  if(route==='device'&&assets)$('#offline').textContent='单文件离线版。请保留原文件及浏览器数据。'
  else if(route==='device'&&'caches' in window)caches.match('/').then(v=>{if($('#offline'))$('#offline').textContent=v?'本机已缓存应用。清理浏览器数据会丢失副本。':'应用尚未缓存，请保持页面打开。'})
  main.scrollTo(0,0)
  window.scrollTo(0,0)
}
function download(data,name){
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([data],{type:'application/octet-stream'}))
  a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),60000)
}
async function act(action){
  const [a,id,k,v]=action.split(':')
  if(page==='reader'&&$('#annotation')&&$('#annotation').value!==reader.note&&['back','home','search','device','learn','collect'].includes(a)&&!confirm('这段批注还没保存。放弃修改并离开？'))return
  if(a==='back')return show(page==='reader'?back:secondaryHistory.pop()||'home',true)
  if(a==='theme'){
    await save(s=>s.theme=s.theme==='dark'?'light':'dark')
    applyTheme();return
  }
  if(a==='capture'){
    const op=await collect([...$('#files').files],$('#url').value.trim(),$('#note').value.trim())
    await save(s=>s.ops.unshift(op));show('queue');toast('手机已保存');return
  }
  if(a==='import')return $('#exchange').click()
  if(a==='export'){
    if(!state.target){show('device');toast('草稿已保留。请先导入工作区文件。');return}
    const body=await save(s=>prepare(opBy(id,s),s.target))
    download(body,id+'.aaoshandoff');show('queue');return
  }
  if(a==='reconcile-request'){
    const request=reconciliationRequest(state.target,opBy(id))
    download(JSON.stringify(request),id+'-reconcile.json')
    toast('已导出核查请求，未发送原件。');return
  }
  if(a==='resend'){
    if(!confirm('为当前收件箱建立一份重送草稿？它仍留在手机，需另行导出并送到桌面。'))return
    await save(s=>resendMissingCapture(s,id))
    show('queue');toast('已创建重送草稿，尚未送出。');return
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
  if(a==='read')return startRead(id,Number(k),Number(v))
  if(a==='resume'){
    const m=state.mark
    const issue=m?markState(m):'还没有保存的阅读位置。'
    ensure(!issue,issue)
    return startRead(m.id,m.k,m.v,m)
  }
  if(a==='prev'||a==='next'){
    const cursor=reader.cursor+(a==='prev'?-1:1)
    const entry=reader.entries[cursor]
    if(!entry)return
    if($('#annotation').value!==reader.note&&!confirm('这段批注还没保存。放弃修改并切换位置？'))return
    reader.cursor=cursor
    reader.note=state.notes?.[entry.place?.anchor_id||[reader.id,reader.k,reader.v,cursor].join('-')]||''
    show('reader');return
  }
  if(a==='bookmark')return bookmark()
  show(a)
}
async function run(fn){
  if(busy)return
  busy=true
  try{await fn()}catch(e){
    toast(e instanceof SyntaxError||e instanceof TypeError?'文件或内容无效，请核对格式。原有记录已保留。':e.message)
  }finally{busy=false}
}
document.addEventListener('click',e=>{
  const button=e.target.closest('[data-a]')
  if(button)run(()=>act(button.dataset.a))
})
function renderSearchResults(){
  const q=searchQuery.toLowerCase().trim()
  if(!q&&!rows().length){$('#results').innerHTML='<div class="pad">还没有资料。'+btn('collect','收资料','link')+'</div>';return}
  $('#results').innerHTML=rows().filter(({i})=>(i.name+' '+(['note','link'].includes(i.kind)?text(i):'')).toLowerCase().includes(q)).map(row).join('')||'<p class="pad">没有匹配的本机资料。</p>'
}
document.addEventListener('input',e=>{
  if(e.target.id==='query'){searchQuery=e.target.value;renderSearchResults()}
})
document.addEventListener('submit',e=>e.preventDefault())
document.addEventListener('change',e=>{
  const field=e.target
  if(field.id==='files')$('#chosen').textContent=[...field.files].map(f=>f.name).join(' · ')
  if(field.id==='versions')run(async()=>{
    const version=Number(field.value)
    field.value=String(reader.v)
    if($('#annotation')&&$('#annotation').value!==reader.note&&!confirm('批注还没保存。放弃并切换版本？'))return
    await startRead(reader.id,reader.k,version)
  })
  if(field.id==='exchange')run(async()=>{
    const file=field.files[0]
    field.value=''
    if(!file)return
    ensure(file.size<=2*1024*1024,'回传文件过大。请选择回执或阅读副本。')
    const data=JSON.parse(await file.text())
    const msg=await save(s=>receive(s,data))
    show('queue');toast(msg)
  })
})
if(!assets&&'serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>toast('应用离线缓存失败。请在本机安全环境重试。'))
try{state=await open();if(state.seq===0)state={...state,theme:'light'};show('home')}catch{main.textContent='无法打开本机存储。请检查浏览器权限与可用空间，再重新打开。'}
