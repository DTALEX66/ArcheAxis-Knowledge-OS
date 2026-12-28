"""Independent selected/scrollable deep-state Chromium proof, not Core/device acceptance.
Reuses the exact current desktop visual evidence helpers and fixed synthetic documents.
No document creation or save is sent; the canvas is an isolated unsaved local draft.
"""
from __future__ import annotations
from collections import Counter
from io import BytesIO
import argparse
import json
from pathlib import Path
import re
from importlib.metadata import version
from PIL import Image
from playwright.sync_api import sync_playwright
import aaos_full_visual_evidence as shared

ROOT=Path(__file__).resolve().parents[2]
GRAPH_FIXTURE=r"""
(() => {
  const previous=window.__TAURI__.core.invoke;
  window.__TAURI__.core.invoke=async(command,request)=>{
    const op=request?.request?.operation,p=request?.request?.payload??{};
    if(command!=='core_command'||op!=='document_graph')return previous(command,request);
    const log=window.__AAOS_VISUAL_MATRIX_LOG__;
    if(p.document_id!=='a0_target_1'||p.version!==1||p.provenance!==true||p.cursor){
      log.push({operation:op,status:409,supplemental:true,unmodeled:true});
      return {status:409,body:{error:'SYNTHETIC_GRAPH_OUTSIDE_DECLARED_FIXTURE'}};
    }
    const read=async id=>(await previous('core_command',{request:{operation:'document_get',payload:{document_id:id}}})).body;
    const d=await read('a0_target_1'),peer=await read('a0_target_2');
    if(d?.document_id!=='a0_target_1'||peer?.document_id!=='a0_target_2'||d.version!==1||peer.version!==1||
       !/^[a-f0-9]{64}$/.test(d.content_sha256)||!/^[a-f0-9]{64}$/.test(peer.content_sha256)){
      log.push({operation:op,status:409,supplemental:true,unmodeled:true});
      return {status:409,body:{error:'SYNTHETIC_FIXED_GRAPH_IDENTITY_MISMATCH'}};
    }
    const center={document_id:d.document_id,version:d.version,content_sha256:d.content_sha256};
    const a={kind:'document',document_id:d.document_id,version:d.version};
    const b={kind:'document',document_id:peer.document_id,version:peer.version};
    // The relation is a declared visual test fixture between existing fixed
    // sample objects, not a claim that a real user or Core persisted it.
    const body={schema:'archeaxis.relation-projection/v1',center,scope:'current_source_versions_to_pinned_center',derived_only:true,
      nodes:[{key:'synthetic-center',reference:a,status:'resolved',object:{title:d.title}},
             {key:'synthetic-peer',reference:b,status:'resolved',object:{title:peer.title}}],
      edges:[{id:'synthetic-edge',from:'synthetic-center',to:'synthetic-peer',direction:'outgoing',
        relation:{id:'synthetic-edge',kind:'supports',label:'合成样本关系',target:b},source_snapshot:center,
        provenance:{kind:'unknown'}}],
      unsupported_sources:[],scan:{scanned:2,next_cursor:null,complete:true},projection_truncated:false,omitted_edges:0};
    const raw=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(body)));
    body.snapshot_sha256=[...new Uint8Array(raw)].map(n=>n.toString(16).padStart(2,'0')).join('');
    log.push({operation:op,status:200,supplemental:true,unmodeled:false,fixture:'declared synthetic relation only'});
    return {status:200,body};
  };
})();
"""
BATCH_FIXTURE=r"""
(() => {
  // Declared fixed, two-member synthetic batch from the versioned
  // FolderRelationsJourney fixture. No source file picker/import/convert/write.
  const prev=window.__TAURI__.core.invoke, log=window.__AAOS_VISUAL_MATRIX_LOG__;
  const text='Original [[image.svg]]', id='visual_batch_src_a', docId='visual_batch_doc_a', batchId='visual_batch_exact';
  const digest=crypto.subtle.digest('SHA-256',new TextEncoder().encode(text)).then(b=>[...new Uint8Array(b)].map(n=>n.toString(16).padStart(2,'0')).join(''));
  async function facts(){
    const sha=await digest, source={source_id:id,source_revision:sha,sha256:sha,original_name:'notes/note.md',imported_at:'2026-12-18 12:45:00'};
    const summary={document_id:docId,title:'固定批次样本笔记',version:1,source_id:id,source_revision:sha,content_sha256:'c'.repeat(64)};
    const doc={...summary,editor_json:{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'合成固定批次笔记正文'}]}]},text_projection:'合成固定批次笔记正文',blocks:[]};
    const list={batch_id:batchId,folder_label:'Synthetic visual vault',expected_members:2,registered_members:2,complete:true,created_at:'2026-12-18 12:45:00'};
    const scope=(await prev('core_command',{request:{operation:'ui_state_read',payload:{}}})).body;
    const pin={workspace_id:scope.workspace_id,restore_epoch:scope.restore_epoch};
    const batch={schema:'archeaxis.ingest-batch/v1',...pin,...list,next_ordinal:null,members:[
      {ordinal:0,relative_path:'notes/note.md',byte_length:text.length,disposition:'pending',source_id:id,source_revision:sha,job_id:null,kind:null,job_state:null},
      {ordinal:1,relative_path:'image.svg',byte_length:10,disposition:'pending',source_id:'visual_batch_src_b',source_revision:'b'.repeat(64),job_id:null,kind:null,job_state:null}
    ]};
    return {source,summary,doc,list,pin,batch};
  }
  window.__TAURI__.core.invoke=async(command,request)=>{
    if(command!=='core_command')return prev(command,request);
    const op=request?.request?.operation,p=request?.request?.payload??{};
    const writes=['source_import','ingest_batch_register','ingest_member_import','ingest_member_enqueue','ingest_member_relations_apply','job_execute','document_create','document_draft'];
    if(writes.includes(op)){log.push({operation:op,status:409,supplemental:true,unmodeled:true,fixture:'READ_ONLY_BATCH_FORBIDS_WRITE'});return {status:409,body:{error:'READ_ONLY_BATCH_FORBIDS_WRITE'}};}
    let body,handled=true;
    if(op==='ingest_batches_list'&&!p.cursor){const f=await facts();body={schema:'archeaxis.ingest-batches/v1',...f.pin,batches:[f.list],next_cursor:null};}
    else if(op==='ingest_batch_get'&&p.batch_id===batchId&&!p.after_ordinal){body=(await facts()).batch;}
    else if(op==='source_get'&&p.source_id===id){body=(await facts()).source;}
    else if(op==='source_original'&&p.source_id===id){const f=await facts();body={source_id:id,name:f.source.original_name,sha256:f.source.sha256,media_type:'text/markdown',content_base64:btoa(text)};}
    else if(op==='anchors_list'&&p.source_id===id){body={anchors:[]};}
    else if(op==='document_get'&&p.document_id===docId || op==='document_version'&&p.document_id===docId&&p.version===1){body=(await facts()).doc;}
    else if(op==='sources_list'){const response=await prev(command,request),f=await facts();if(response.status!==200||!Array.isArray(response.body?.sources))return response;body={...response.body,sources:[...response.body.sources,f.source]};}
    else if(op==='documents_list'&&p.cursor==='visual-batch-next'){const f=await facts(),first=await prev(command,{request:{operation:'documents_list',payload:{}}});body={next_cursor:null,snapshot_count:first.body.snapshot_count+1,documents:[f.summary]};}
    else if(op==='documents_list'&&!p.cursor){const response=await prev(command,request),f=await facts();if(response.status!==200||!Array.isArray(response.body?.documents))return response;
      // At 1280, the linked saved document is on the next explicit list page.
      body=innerWidth===1280?{...response.body,snapshot_count:response.body.snapshot_count+1,next_cursor:'visual-batch-next'}:{...response.body,snapshot_count:response.body.snapshot_count+1,documents:[...response.body.documents,f.summary]};}
    else {handled=false;}
    if(!handled)return prev(command,request);
    log.push({operation:op,status:200,supplemental:true,unmodeled:false,fixture:'declared fixed visual batch',identity:op==='ingest_batch_get'?batchId:op.startsWith('document_')?docId:undefined});
    return {status:200,body};
  };
})();
"""

TARGET_STATE="""el => {
  const rect=n=>{const r=n.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,right:r.right,bottom:r.bottom}};
  const target=rect(el),owners=[];
  let clip={left:0,top:0,right:innerWidth,bottom:innerHeight};
  for(let n=el.parentElement;n;n=n.parentElement){
    const s=getComputedStyle(n),r=rect(n),inside={left:r.x+n.clientLeft,top:r.y+n.clientTop,right:r.x+n.clientLeft+n.clientWidth,bottom:r.y+n.clientTop+n.clientHeight};
    if(/auto|scroll|hidden|clip/.test(s.overflowY)){clip.top=Math.max(clip.top,inside.top);clip.bottom=Math.min(clip.bottom,inside.bottom)}
    if(/auto|scroll|hidden|clip/.test(s.overflowX)){clip.left=Math.max(clip.left,inside.left);clip.right=Math.min(clip.right,inside.right)}
    if(/auto|scroll/.test(s.overflowY)&&n.scrollHeight>n.clientHeight+2){
      owners.push({tag:n.tagName,cls:typeof n.className==='string'?n.className:'',
        aria:n.getAttribute('aria-label'),rect:r,top:n.scrollTop,max:n.scrollHeight-n.clientHeight,
        scrollHeight:n.scrollHeight,clientHeight:n.clientHeight,overflowY:s.overflowY,scrollbarWidth:s.scrollbarWidth,
        scrollbarGutter:s.scrollbarGutter,scrollbarPixels:n.offsetWidth-n.clientWidth-n.clientLeft});
    }
  }
  const root=document.scrollingElement,rs=getComputedStyle(root);
  if(root.scrollHeight>root.clientHeight+2&&!owners.some(o=>o.tag===root.tagName))
    owners.push({tag:root.tagName,cls:'document scroll root',aria:null,rect:{x:0,y:0,width:innerWidth,height:innerHeight,right:innerWidth,bottom:innerHeight},top:root.scrollTop,max:root.scrollHeight-root.clientHeight,scrollHeight:root.scrollHeight,clientHeight:root.clientHeight,overflowY:rs.overflowY,scrollbarWidth:rs.scrollbarWidth,scrollbarGutter:rs.scrollbarGutter,scrollbarPixels:innerWidth-root.clientWidth});
  const x=target.x+target.width/2,y=target.y+target.height/2;
  const hit=document.elementFromPoint(x,y),whole=target.x>=clip.left-1&&target.y>=clip.top-1&&target.right<=clip.right+1&&target.bottom<=clip.bottom+1;
  return {target,clip,owners,whole,hit:!!hit&&(hit===el||el.contains(hit)),text:(el.getAttribute('aria-label')||el.innerText||'').trim().slice(0,180),
    nav:!!document.querySelector('[data-fusion-workspace]')?.querySelector('nav[aria-label="工作区入口"]')?.getClientRects().length,
    windowY:scrollY};
}"""

def exact_button(page,name):
 loc=page.get_by_role('button',name=name,exact=True)
 loc.wait_for(state='attached')
 if loc.count()!=1:raise AssertionError('ambiguous exact role '+name)
 return loc
def fixed_doc(page):
 loc=page.get_by_role('button',name='打开文档 引用目标 1 · 独立历史正文',exact=True)
 loc.wait_for(state='visible')
 if loc.count()!=1:raise AssertionError('fixed document choice not unique')
 return loc

def board_rect(page,selector):
 return page.locator(selector).evaluate("n=>({rect:n.getBoundingClientRect().toJSON(),clientWidth:n.clientWidth,clientHeight:n.clientHeight,scrollWidth:n.scrollWidth,scrollHeight:n.scrollHeight})")

def shot(page,label,out,case,stitch,pre=None):
 page.wait_for_load_state('networkidle')
 page.evaluate("async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))}")
 scene,geometry=shared.actual_scene(page,stitch)
 assert scene['route']==case.get('view_route',case['page']) and scene['viewport']==case['viewport'] and scene['style']=='sideglass' and scene['theme']==case['theme']
 basename=case['id']+'-'+label+'.png'
 b=page.screenshot(path=str(out/basename),full_page=False,animations='disabled')
 with Image.open(BytesIO(b)) as im:assert list(im.size)==case['viewport']
 case['shots'].append({'file':basename,'sha256':shared.sha(b),'bytes':len(b),'scene':scene,'geometry':geometry,'interaction':pre})
 if case['page']=='05':
  obs=scene['layout_observation'];assert obs['status']=='OBSERVED','research outer edge not observed'
  if obs['business']['edgeGate']:
   assert obs['business']['edgeBox'] is not None and 'full business frame not on shared 24px inline edges' not in obs['errors'],'research selected peer outer edge differs'

def user_scroll_target(page,target):
 target.wait_for(state='attached')
 before=target.evaluate(TARGET_STATE)
 moves=[]
 for _ in range(8):
  state=target.evaluate(TARGET_STATE)
  if state['whole'] and state['hit']:break
  choices=[o for o in state['owners'] if o['rect']['bottom']>10 and o['rect']['right']>10 and o['rect']['x']<page.viewport_size['width']-10 and o['rect']['y']<page.viewport_size['height']-10 and (o['max']-o['top']>2 or o['top']>2)]
  if not choices:break
  owner=choices[0];r=owner['rect']
  # Scroll the column containing the target, not the middle of a wide
  # common owner where an unrelated nested document scroller can consume it.
  # The existing full exposure + actual hit test at the end remains mandatory.
  left=max(0,r['x'],state['clip']['left']);right=min(page.viewport_size['width'],r['right'],state['clip']['right'])
  top=max(0,r['y'],state['clip']['top']);bottom=min(page.viewport_size['height'],r['bottom'],state['clip']['bottom'])
  assert right-left>4 and bottom-top>4,{'owner':owner,'target':state}
  x=max(left+2,min(right-2,state['target']['x']+state['target']['width']/2));y=(top+bottom)/2
  receiver=page.evaluate("([x,y])=>{const n=document.elementFromPoint(x,y);return n?{tag:n.tagName,cls:typeof n.className==='string'?n.className:'',aria:n.getAttribute('aria-label'),owner:n.closest('[data-business-scroll-owner]')?.dataset.businessScrollOwner??null}:null}",[x,y])
  assert receiver is not None,{'point':[x,y],'owner':owner}
  delta=state['target']['bottom']-state['clip']['bottom']+52
  if state['target']['y']<state['clip']['top']:delta=state['target']['y']-state['clip']['top']-52
  if abs(delta)<36:delta=64
  page.mouse.move(x,y);page.mouse.wheel(0,max(-1500,min(1500,delta)));page.wait_for_timeout(160)
  after=target.evaluate(TARGET_STATE);moves.append({'owner':owner,'wheel':[x,y,delta],'receiver':receiver,'after':after})
 after=target.evaluate(TARGET_STATE)
 if not (after['whole'] and after['hit']):raise AssertionError('real wheel failed to expose/hit last target: '+str(after)[:700])
 return {'before':before,'moves':moves,'after':after}

def deep_case(page,p,shoot,case,a0):
 if p=='03' or p=='20':
  if p=='20':
   # Existing A0 fixture advances only its own synthetic document versions.
   # No product document write or actual user material is involved.
   page.evaluate('window.__A0_DOCUMENT_FIXTURE__.advance()')
   case['fixture_version_setup']='A0 synthetic advance() current v2; old v1 retained'
   refresh=page.get_by_role('button',name='刷新资料列表',exact=True)
   if refresh.count()==1:refresh.click()
   page.wait_for_function("[...document.querySelectorAll('button[data-context-command=read]')].some(n=>n.getAttribute('aria-label')?.includes('引用目标 1')&&n.closest('li,tr,article,[data-context-surface]')?.innerText.includes('v2'))")
  fixed_doc(page).click()
  editor=page.get_by_role('textbox',name='文档草稿',exact=True);editor.wait_for()
  expected='当前新正文 1 v2' if p=='20' else '绑定历史正文 1 v1'
  if expected not in editor.inner_text():raise AssertionError('fixed opened paper text mismatch')
  if p=='03':
   exact_button(page,'属性与引用').click();page.locator('.stitch-reader-details').wait_for()
   # Ordinary fixed document must not contain a global folder intake, a batch
   # disclosure for an unrelated source, or any management shortcut.
   reader=page.get_by_role('region',name='阅读与编辑文档视图',exact=True)
   assert reader.locator('.reader-batch-tools').count()==0
   assert reader.get_by_role('button',name='读取历史批次',include_hidden=True).count()==0
   assert reader.get_by_role('button',name='前往资料处理 · 本批次',include_hidden=True).count()==0
   material=reader.evaluate("""n=>{
     const l=n.querySelector('.stitch-reader-spread'),r=n.querySelector('.stitch-reader-details'),body=l?.querySelector('[data-business-scroll-owner="reader-body"]'),paper=body?.querySelector('.tiptap'),title=body?.querySelector('.tide-reader-title');
     const read=e=>{if(!e)return null;const s=getComputedStyle(e);return {background:s.backgroundImage,color:s.backgroundColor,borderRadius:s.borderRadius,rect:e.getBoundingClientRect().toJSON(),overflowY:s.overflowY}};
     return {left:read(l),right:read(r),paper:read(paper),title:read(title),body:read(body),bodyOwnsPaper:!!body?.contains(paper),
       peers:[l?.dataset.businessGlassFrame,r?.dataset.businessGlassFrame],nestedPeer:!!body?.querySelector('[data-business-glass-frame="peer"]')};
   }""")
   assert material['peers']==['peer','peer'] and material['bodyOwnsPaper'] and not material['nestedPeer'],material
   assert all(material['left'][k]==material['right'][k] for k in ('background','color','borderRadius')),material
   assert material['paper']['color'] not in ('transparent','rgba(0, 0, 0, 0)'),material
   shoot('opened-fixed-paper',{'paper':board_rect(page,'.stitch-reader-spread'),'visible_text':expected,'read_only_history':False,'material':material,'ordinary_batch_absent':True})
   # Exercise the same real P16 history / fixed-member transfer as the locked
   # FolderRelationsJourney. The host returns only a declared synthetic batch.
   a0.navigate_ui_page(page,'16');case['view_route']='16';shared.close_utility(page)
   folder=page.locator('.exchange-folder-import');folder.wait_for()
   if folder.get_attribute('open') is None:folder.locator(':scope > summary').click()
   history=folder.get_by_role('button',name='读取历史批次',exact=True);history.wait_for();history.click()
   folder.get_by_role('button',name='查看批次 Synthetic visual vault',exact=True).click()
   mapping=folder.get_by_role('button',name='映射此原件中的链接',exact=True);mapping.wait_for()
   shoot('p16-history-and-fixed-member',{'scope':'explicit saved synthetic batch, no import/convert'})
   mapping.click()
   page.wait_for_function("document.querySelector('[data-current-page-id]')?.dataset.currentPageId==='03'")
   case['view_route']='03'
   panel=page.get_by_role('region',name='文件夹原件链接接入',exact=True);panel.wait_for()
   note=page.get_by_role('article',name='文档正文与编辑',exact=True)
   if case['viewport'][0]==1280:
    raw=page.locator('.p03-reader-aux .reader-batch-tools');raw.wait_for()
    assert raw.count()==1 and raw.get_attribute('open') is not None
    assert raw.get_by_role('button',name='读取历史批次',include_hidden=True).count()==0
    read=raw.get_by_role('button',name='读取完整批次映射',exact=True)
    access=user_scroll_target(page,read);read.click()
    raw.get_by_label('链接目标 image.svg',exact=True).wait_for()
    more=raw.get_by_role('button',name='读取更多已保存文档',exact=True);user_scroll_target(page,more);more.click()
    candidate=raw.get_by_role('button',name='固定批次样本笔记 · 第 1 版',exact=True)
    candidate.wait_for();user_scroll_target(page,candidate)
    shoot('fixed-raw-member-mapping',{'scope':'first list page has raw member; explicit next document page loaded','read_access':access})
    candidate.click()
   note.wait_for();editor=note.get_by_role('textbox',name='文档草稿',exact=True);editor.wait_for();assert '合成固定批次笔记正文' in editor.inner_text()
   batch=page.locator('.stitch-reader-details [data-business-scroll-owner="reader-inspector"] .reader-batch-tools')
   batch.wait_for();assert batch.count()==1 and batch.get_attribute('open') is not None
   linked=page.locator('.stitch-reader-page[data-stitch-library="reader"]:visible')
   assert linked.get_attribute('data-reader-layout')=='split','linked saved document still uses the old unbounded reader layout'
   linked_material=linked.evaluate("""n=>{
     const l=n.querySelector('.stitch-reader-spread'),r=n.querySelector('.stitch-reader-details'),body=l?.querySelector('[data-business-scroll-owner="reader-body"]'),inspector=r?.querySelector('[data-business-scroll-owner="reader-inspector"]:not([hidden])');
     const read=e=>{if(!e)return null;const s=getComputedStyle(e);return {background:s.backgroundImage,color:s.backgroundColor,borderRadius:s.borderRadius,rect:e.getBoundingClientRect().toJSON(),overflowY:s.overflowY,clientHeight:e.clientHeight,scrollHeight:e.scrollHeight,scrollTop:e.scrollTop}};
     return {left:read(l),right:read(r),body:read(body),inspector:read(inspector),peers:[l?.dataset.businessGlassFrame,r?.dataset.businessGlassFrame],
       header:read(n.querySelector('[data-sideglass-compact-header]')||n.querySelector('[data-sideglass-stage-header]'))};
   }""")
   assert linked_material['peers']==['peer','peer'] and linked_material['body'] and linked_material['inspector'],linked_material
   assert all(linked_material['left'][k]==linked_material['right'][k] for k in ('background','color','borderRadius')),linked_material
   assert linked_material['right']['rect']['width']>=320,linked_material
   assert abs(linked_material['left']['rect']['top']-linked_material['right']['rect']['top'])<=1 and abs(linked_material['left']['rect']['bottom']-linked_material['right']['rect']['bottom'])<=1,linked_material
   assert all(linked_material[k]['overflowY'] in ('auto','scroll') and linked_material[k]['clientHeight']>0 for k in ('body','inspector')),linked_material
   assert page.locator('.stitch-reader-page:visible .reader-batch-tools').count()==1
   assert page.locator('.stitch-reader-page:visible [aria-label="目录批量导入"]').count()==0
   assert page.get_by_role('button',name='读取历史批次',include_hidden=False).count()==0
   history=batch.get_by_role('button',name='读取完整批次映射',exact=True)
   access=user_scroll_target(page,history);history.click()
   target=batch.get_by_label('链接目标 image.svg',exact=True);target.wait_for()
   last=user_scroll_target(page,target)
   # Actual keyboard round trip from this visible native select. No option
   # is changed, and neither the mapping nor the document is written.
   target.press('Tab');page.keyboard.press('Shift+Tab')
   assert target.evaluate('n=>document.activeElement===n'),'fixed attachment control not keyboard reachable'
   shoot('batch-fold-expanded',{'read_access':access,'target_access':last,'linked_material':linked_material,'keyboard_target_retained':True,'scope':'fixed member; actual batch read; no target selected or saved'})
   properties=exact_button(page,'属性与引用')
   properties.click();assert not batch.is_visible()
   properties.click();assert batch.is_visible() and batch.get_attribute('open') is not None,'fixed batch fold not retained when reopened'
   assert batch.get_by_label('链接目标 image.svg',exact=True).count()==1
   shoot('batch-fold-reopened',{'batch_pending':'NOT_EXERCISED: no mutation or ACK simulation','retained_open':True})
   return_batch=batch.get_by_role('button',name='前往资料处理 · 本批次',exact=True)
   revisit=user_scroll_target(page,return_batch)
   scroll_now=batch.locator('xpath=ancestor::*[@data-business-scroll-owner="reader-inspector"]').evaluate("n=>({client:n.clientHeight,scroll:n.scrollHeight,top:n.scrollTop,overflow:getComputedStyle(n).overflowY})")
   assert scroll_now['overflow'] in ('auto','scroll')
   if scroll_now['scroll']>scroll_now['client']+2:
    assert any(o['aria']=='内容详情滚动区域' for o in revisit['after']['owners']),'overflowing linked inspector has no actual independent scroller'
   header_now=linked.locator('[data-sideglass-stage-header]').first.bounding_box()
   header_initial=linked_material['header']['rect'] if linked_material['header'] else None
   assert header_now and header_initial and abs(header_now['y']-header_initial['y'])<=1,'right scroll displaced the fixed business header'
   return_batch.press('Tab');page.keyboard.press('Shift+Tab')
   assert return_batch.evaluate('n=>document.activeElement===n'),'return control not keyboard reachable'
   return_batch.press('Enter')
   page.wait_for_function("document.querySelector('[data-current-page-id]')?.dataset.currentPageId==='16'")
   case['view_route']='16'
   fixed=page.get_by_role('button',name='读取当前原件所在批次',exact=True);fixed.wait_for()
   shoot('returned-to-original-batch',{'return_access':revisit,'inspector_scroll':scroll_now,'header_y_before_after':[header_initial['y'],header_now['y']],'keyboard_return':True,'fixed_batch_recovery_exists':True,'scope':'no files chosen or executed'})
  else:
   case['view_route']='03'
   shoot('opened-current-v2',{'paper':board_rect(page,'.stitch-reader-spread'),'visible_text':expected})
   a0.navigate_ui_page(page,'20');case['view_route']='20'
   if not page.get_by_role('region',name='正文与原件滚动区',exact=True).is_visible():
    fixed_doc(page).click()
   paper=page.get_by_label('文档正文与编辑',exact=True);paper.wait_for()
   assert paper.get_by_text('当前保存正文',exact=True).is_visible()
   old=page.get_by_role('button',name='只读查看第 1 版',exact=True)
   if not old.is_visible():exact_button(page,'版本').click()
   old.wait_for();old.click()
   history=page.get_by_role('region',name='历史版本详情',exact=True)
   history.wait_for()
   if '绑定历史正文 1 v1' not in history.inner_text():raise AssertionError('fixed historical v1 text mismatch')
   shoot('opened-historical-v1',{'paper':board_rect(page,'.stitch-reader-spread'),'visible_text':'绑定历史正文 1 v1','read_only_history':True,'current_v2_preserved':expected})
 elif p=='04':
  b=page.get_by_role('button',name=re.compile(r'^引用目标 1 .*v1$'));b.wait_for(state='visible')
  assert b.count()==1;b.click()
  graph=page.get_by_label('同版本关系图',exact=True);graph.wait_for()
  assert graph.locator('[data-graph-node]').count()==2 and graph.locator('[data-relation-label]').count()==1
  before=board_rect(page,'.constellation-graph')
  shoot('fixed-two-node-graph',{'graph':before,'declared_synthetic_edges':1})
  zoom=graph.get_by_label('关系图缩放',exact=True).inner_text()
  graph.get_by_role('button',name='放大关系图',exact=True).click()
  now=graph.get_by_label('关系图缩放',exact=True).inner_text();assert now!=zoom
  shoot('graph-real-zoom',{'scale_before':zoom,'scale_after':now,'graph':board_rect(page,'.constellation-graph')})
 elif p=='05':
  exact_button(page,'打开研究文档与版本').click()
  tools=page.locator('details.research-document-tools')
  tools.wait_for(state='attached')
  if tools.get_attribute('open') is None:tools.locator(':scope > summary').click()
  page.get_by_role('button',name='SYNTHETIC · Stitch 研究导航样本 · 版本 1',exact=True).click()
  # The actual retained desktop rail defaults to transient peek (aria-hidden
  # and inert while parked). Use the same genuine top-left control the user
  # uses, including reopening after the auto-close on section selection.
  nav=page.get_by_role('navigation',name='研究内容导航',exact=True)
  def open_research_rail():
   if not nav.is_visible():
    trigger=page.get_by_role('button',name='呼出左侧导航',exact=True)
    trigger.wait_for(state='visible');trigger.click()
   nav.wait_for(state='visible')
  open_research_rail()
  nav.get_by_role('button',name='证据对照',exact=True).click()
  q=page.get_by_role('textbox',name='研究问题',exact=True)
  q.wait_for();assert 'SYNTHETIC' in q.input_value()
  shoot('opened-research-question',{'question':q.input_value()})
  open_research_rail()
  nav.get_by_role('button',name=re.compile(r'^文献与批注')).click()
  page.locator('[data-research-material="probe_material_a"]').wait_for()
  page.locator('[data-research-material="probe_material_b"]').wait_for()
  shoot('opened-fixed-materials',{'read_only_fixture_materials':2})
  # Same fixed source and saved document; unsaved local synthetic question.
  editor=page.get_by_role('region',name='研究编辑区',exact=True)
  context=page.get_by_role('region',name='当前研究问题',exact=True)
  context.wait_for();assert '固定版本 V1' in context.inner_text()
  complete=context.get_by_role('button',name='查看完整问题',exact=True)
  user_scroll_target(page,complete);complete.click();q.wait_for()
  long='比较两个独立证据的原文差异？\n'+'核对完整出处与用户判断。'*35+'问题尾部必须保留🙂'
  q.fill(long)
  open_research_rail();nav.get_by_role('button',name=re.compile(r'^文献与批注')).click()
  context.wait_for()
  assert context.count()==1 and '未保存问题草稿' in context.inner_text() and '比较两个独立证据' in context.inner_text() and '问题尾部必须保留' not in context.inner_text()
  assert not q.is_visible()
  def tracks(expected):
   g=page.locator('.research-workspace-grid:visible')
   measure=g.evaluate("""n=>{const a=n.querySelector(':scope > .research-main-column'),b=n.querySelector(':scope > .research-related-materials');return {columns:getComputedStyle(n).gridTemplateColumns,grid:n.getBoundingClientRect().toJSON(),main:a.getBoundingClientRect().toJSON(),related:b.getBoundingClientRect().toJSON(),overflow:n.scrollWidth-n.clientWidth};}""")
   ratio=measure['main']['width']/measure['related']['width']
   assert abs(ratio-expected)<.08 and measure['overflow']<=1,measure
   return measure
  no_preview=tracks(1.5);assert editor.get_attribute('data-fixed-preview-open') is None
  shoot('long-question-and-authoring-60-40',{'layout':no_preview,'summary':context.inner_text(),'full_question_length':len(long)})
  context.get_by_role('button',name='查看完整问题',exact=True).click();q.wait_for();assert q.input_value()==long
  assert context.count()==0
  open_research_rail();nav.get_by_role('button',name=re.compile(r'^文献与批注')).click();context.wait_for()
  related=page.get_by_role('complementary',name='相关资料',exact=True)
  source=related.get_by_role('button',name='在此预览固定原件',exact=True)
  first=page.locator('[data-research-material="probe_material_a"]')
  assert first.locator('.research-evidence-preview').count()==0
  assert related.locator('.tide-fixed').count()==0
  first.get_by_role('textbox',name='材料说明 1',exact=True).fill('合成原件未保存补充')
  assert page.evaluate("window.__STITCH_PROBE_CALLS__.filter(x=>x.operation==='source_original').length")==0,'unexpected eager original read'
  access=user_scroll_target(page,source);source.click()
  pinned=page.get_by_role('complementary',name='固定版本嵌入阅读',exact=True);pinned.wait_for()
  original=pinned.get_by_text('a0 门禁样板原件：仅供宿主回读导航层级使用',exact=True);original.wait_for()
  assert editor.get_attribute('data-fixed-preview-open')=='true'
  opened=tracks(1.0)
  assert page.evaluate("window.__STITCH_PROBE_CALLS__.filter(x=>x.operation==='source_original').length")==1
  shoot('explicit-fixed-original-50-50',{'layout':opened,'access':access,'source':'verified synthetic original'})
  close=pinned.get_by_role('button',name='收起嵌入',exact=True);user_scroll_target(page,close);close.click()
  assert source.evaluate("n=>document.activeElement===n")
  assert editor.get_attribute('data-fixed-preview-open') is None
  tracks(1.5)
  second=page.locator('[data-research-material="probe_material_b"]')
  second.get_by_role('button',name='材料 2 · 选择对照',exact=True).click()
  second.get_by_role('textbox',name='材料说明 2',exact=True).fill('合成固定文档未保存补充')
  fixed=related.get_by_role('button',name='打开固定引用',exact=True);user_scroll_target(page,fixed);fixed.click()
  pinned.wait_for();pinned.get_by_text('绑定历史正文 1 v1',exact=True).wait_for()
  fixed_tracks=tracks(1.0)
  assert page.evaluate("window.__STITCH_PROBE_CALLS__.some(x=>x.operation==='document_version'&&x.payload.document_id==='a0_target_1'&&x.payload.version===1)")
  shoot('independent-fixed-document-50-50',{'layout':fixed_tracks,'fixed_document':'a0_target_1 v1'})
  pinned.press('Escape');assert not pinned.is_visible()
  first.get_by_role('button',name='材料 1 · 选择对照',exact=True).click()
  assert first.get_by_role('textbox',name='材料说明 1',exact=True).input_value()=='合成原件未保存补充'
  second.get_by_role('button',name='材料 2 · 选择对照',exact=True).click()
  assert second.get_by_role('textbox',name='材料说明 2',exact=True).input_value()=='合成固定文档未保存补充'
  context.get_by_role('button',name='查看完整问题',exact=True).click();q.wait_for();assert q.input_value()==long
  calls=page.evaluate("window.__STITCH_PROBE_CALLS__.filter(x=>/^(public_research|model_|document_create|document_draft)/.test(x.operation))")
  assert not calls,'research visual probe must not save, search publicly or invoke models'
  shoot('full-question-restored-with-local-draft',{'question_length':len(long),'writes_or_model_calls':len(calls)})
 elif p=='21':
  exact_button(page,'新表达草稿').click()
  board=page.get_by_label('表达画布',exact=True);board.wait_for()
  for i,label in enumerate(('合成学习节点：问题','合成学习节点：证据'),1):
   board.get_by_role('button',name='添加文本节点',exact=True).click()
   board.get_by_role('textbox',name=f'节点文字 {i}',exact=True).fill(label)
  board.get_by_label('连线起点',exact=True).select_option(index=1)
  board.get_by_label('连线终点',exact=True).select_option(index=2)
  board.get_by_role('textbox',name='新连线文字',exact=True).fill('合成证据关系')
  board.get_by_role('button',name='添加连线',exact=True).click()
  board.get_by_role('button',name='适应全部',exact=True).click()
  assert board.locator('.expression-node').count()==2 and board.locator('.expression-edge-label').count()==1
  shoot('unsaved-two-node-canvas',{'canvas':board_rect(page,'.expression-viewport')})
  board.get_by_role('button',name='专注画布',exact=True).click()
  board.get_by_role('button',name='返回工具',exact=True).wait_for()
  shoot('canvas-focus',{'canvas':board_rect(page,'.expression-viewport'),'scope':'unsaved local draft'})
 elif p in ('16','17','19'):
  if p=='16':
   # The current visible originals panel only. Not detached tabs or hidden summaries.
   target=page.locator('.exchange-handoff-disclosure > summary')
  elif p=='17':target=page.locator('.capability-directory button[data-entry-id]:visible').last
  else:target=page.locator('.appearance-preference-scroll .usage-guide-reference > summary')
  target.wait_for(state='attached')
  shoot('before-scroll',{'target':target.evaluate(TARGET_STATE)})
  trace=user_scroll_target(page,target)
  shoot('real-scroll-target-complete',trace)
  if p=='19':
   # Safe user keyboard disclosure, no setting save/reset.
   target.press('Enter');assert target.locator('xpath=..').get_attribute('open') is not None
   shoot('guide-keyboard-expanded',{'focused':target.evaluate('n=>document.activeElement===n')})
   target.press('Enter')
   jump=exact_button(page,'编辑背景与配色');assert jump.is_visible()
   jump.click()
   assert page.evaluate("document.activeElement?.matches('.appearance-background-destination')")
   last=page.get_by_role('button',name='选择本机背景图',exact=True)
   if last.count()==1:
    trace=user_scroll_target(page,last);shoot('background-choice-reachable',trace)
  elif p=='16':
   target.press('Enter');assert target.locator('xpath=..').get_attribute('open') is not None
   shoot('handoff-keyboard-expanded',{'focused':target.evaluate('n=>document.activeElement===n')})
  elif p=='17':
   entry=target.get_attribute('data-entry-id')
   assert entry
   target.press('Enter')
   page.wait_for_function("document.querySelector('[data-current-page-id]')?.dataset.currentPageId==='18'")
   case['view_route']='18'
   detail=page.locator('[data-capability-detail-focus="true"]:visible')
   detail.wait_for()
   shoot('last-family-detail-open',{'selected_entry':entry,'detail_title':detail.inner_text(),'navigation_only':True})
 else:raise ValueError(p)

def main():
 p=argparse.ArgumentParser(description=__doc__)
 p.add_argument('--expected-head',required=True);p.add_argument('--build-receipt',required=True,type=Path);p.add_argument('--out',required=True,type=Path)
 a=p.parse_args();out=a.out.resolve();out.mkdir(parents=True,exist_ok=False)
 report={'schema':'archeaxis.supplemental-deep-visual/v1','scope':'ACTUAL_CHROMIUM_SYNTHETIC_FIXED_READ_ONLY_OR_UNSAVED_CANVAS','status':'BLOCKED','real_core':'NOT_EXECUTED','native_device':'NOT_EXECUTED','cases':[],'errors':[]}
 try:
  if version('playwright')!='1.61.0':raise RuntimeError('locked browser required')
  a0=shared.load('a0_browser_smoke',ROOT/'scripts/a0_browser_smoke.py');stitch=shared.load('stitch_fixture',ROOT/'scripts/probes/stitch_ui_browser.py')
  before,build,dist=shared.verify_identity(ROOT,a0,a.build_receipt,a.expected_head)
  report.update(source_revision=before,build_receipt=build,index_sha256=shared.sha((dist/'index.html').read_bytes()))
  stub=shared.synthetic_matrix_fixture(a0,stitch)+GRAPH_FIXTURE
  report['fixture_sha256']=shared.sha(stub.encode())
  report['p03_fixed_batch_fixture_sha256']=shared.sha((stub+BATCH_FIXTURE).encode())
  if not re.fullmatch(r'http://127\.0\.0\.1:[0-9]{1,5}',a0.URL):raise RuntimeError('unsupported fixture origin')
  init='(() => {if (window.top !== window || location.origin !== '+json.dumps(a0.URL)+" || !window.isSecureContext || typeof globalThis.crypto?.subtle?.digest !== 'function') return;\n"+stub+"\n})();"
  p03_init=init.replace(stub,stub+BATCH_FIXTURE,1)
  specs=[(vp,'white',p) for vp in a0.DESKTOP_MATRIX for p in ('03','04','05','16','17','19','20','21')]
  specs += [(vp,'black','19') for vp in a0.DESKTOP_MATRIX if vp[1]==1920]
  # Keep all original 17 cases and add actual P05 deep black in both windows.
  specs += [(vp,'black','05') for vp in a0.DESKTOP_MATRIX]
  report['expected_cases']=len(specs)
  with a0.serve_frontend(dist) as frontend,sync_playwright() as pw:
   report['frontend']=frontend;browser=pw.chromium.launch(headless=True);report['chromium']=browser.version
   try:
    for vp,theme,pid in specs:
     _,w,h,_=vp
     case={'id':f'P{pid}-{w}x{h}-{theme}','page':pid,'viewport':[w,h],'theme':theme,'shots':[],'browser_errors':[],'status':'FAILED'}
     errors=case['browser_errors'];page=None
     ctx=browser.new_context(**a0.viewport_options(vp),reduced_motion='reduce',service_workers='block')
     try:
      ctx.add_init_script(p03_init if pid=='03' else init);ctx.route('**/*',lambda route:a0.route_fixture_request(route,errors));ctx.route_web_socket('**/*',lambda _:None)
      page=ctx.new_page();page.set_default_timeout(8000);page.on('pageerror',lambda e:errors.append(str(e)));page.on('console',lambda m:errors.append(m.text) if m.type=='error' else None)
      page.goto(a0.URL,wait_until='networkidle')
      actual=page.evaluate("""async () => ({origin:location.origin,secure:isSecureContext,sha:[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('AAOS-deep-visual')))].map(n=>n.toString(16).padStart(2,'0')).join('')})""")
      if actual!={'origin':a0.URL,'secure':True,'sha':shared.sha(b'AAOS-deep-visual')}:raise RuntimeError('actual secure loopback native SHA failed')
      a0.pause_first_use_guide(page);shared.theme_and_style(page,a0,theme,'sideglass');shared.close_utility(page)
      a0.navigate_ui_page(page,'02' if pid in ('03','20') else pid);shared.close_utility(page)
      deep_case(page,pid,lambda label,extra=None:shot(page,label,out,case,stitch,extra),case,a0)
      calls=[x for s in case['shots'] for x in s['scene']['fixture']]+page.evaluate('window.__AAOS_VISUAL_MATRIX_LOG__??[]')
      case['fixture_limits']=[x for x in calls if x.get('unmodeled') or x.get('status') not in (200,201)]
      case['authored_document_writes']=[x for x in calls if x.get('operation') in ('document_create','document_draft','personal_resources_organize','source_import','ingest_batch_register','ingest_member_import','ingest_member_enqueue','ingest_member_relations_apply','job_execute')]
      assert not case['authored_document_writes'],'no real or simulated authored save intended'
      case['status']='CAPTURED_REVIEW' if errors else 'CAPTURED'
     except Exception as e:
      case['error']=str(e)[:1600]
      if page is not None:
       try:shot(page,'actual-failure',out,case,stitch)
       except Exception as e:case['failure_screenshot_error']=str(e)[:500]
     finally:
      ctx.close();report['cases'].append(case);shared.write_json(out/'deep-matrix.json',report)
   finally:browser.close()
  report['source_consistent']=shared.verify_identity(ROOT,a0,a.build_receipt,a.expected_head)[0]==before
  report['index_consistent']=shared.sha((dist/'index.html').read_bytes())==report['index_sha256']
  report['status']='CAPTURED_PENDING_REVIEW' if all(c['status']=='CAPTURED' for c in report['cases']) and len(report['cases'])==report['expected_cases'] and report['source_consistent'] and report['index_consistent'] else 'INCOMPLETE_OR_REVIEW_REQUIRED'
  return 0 if report['status']=='CAPTURED_PENDING_REVIEW' else 3
 except Exception as e:
  report['errors'].append(str(e));return 3
 finally:shared.write_json(out/'deep-matrix.json',report)
if __name__=='__main__':raise SystemExit(main())
