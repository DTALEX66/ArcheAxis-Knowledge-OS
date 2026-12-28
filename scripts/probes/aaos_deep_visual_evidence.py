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

# This additional fixture is deliberately long and paginated at both sizes.
# The original nineteen cases retain their unchanged short/native graph and
# fixed batch fixtures. Long document and original identities are distinct.
LONG_BATCH_FIXTURE=BATCH_FIXTURE.replace(
    "const text='Original [[image.svg]]',",
    "const text='Original [[image.svg]]\\n'+Array.from({length:55},(_,i)=>'Original section '+(i+1)+' — exact source passage.').join('\\n'),"
).replace(" — exact source passage."," - exact source passage.").replace(
    "body=innerWidth===1280?",
    "body=true?"
).replace(
    "const summary={document_id:docId,title:'固定批次样本笔记',version:1,source_id:id,source_revision:sha,content_sha256:'c'.repeat(64)};\n    const doc={...summary,editor_json:{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'合成固定批次笔记正文'}]}]},text_projection:'合成固定批次笔记正文',blocks:[]};",
    """const passages=['合成固定批次笔记正文',...Array.from({length:55},(_,i)=>'固定笔记第 '+(i+1)+' 段：保留当前文档和原件的独立核对。')];
    const editor_json={type:'doc',content:passages.map(text=>({type:'paragraph',content:[{type:'text',text}]}))};
    const docDigest=[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(editor_json))))].map(n=>n.toString(16).padStart(2,'0')).join('');
    const summary={document_id:docId,title:'固定批次样本笔记',version:1,source_id:id,source_revision:sha,content_sha256:docDigest};
    const doc={...summary,editor_json,text_projection:passages.join('\\n'),blocks:[]};"""
)

TEACHING_FIXTURE=r"""
(() => {
  // Declared saved read-only v2 records matching the independently tested
  // requirement -> proposal -> delivery contract. No course or model action.
  const prev=window.__TAURI__.core.invoke,log=window.__AAOS_VISUAL_MATRIX_LOG__;
  const identities=[['material-goal','requirement',null],['material-plan','proposal','material-goal'],['material-delivery','delivery','material-plan']];
  const records=Promise.all(identities.map(async ([id,kind,parent_id])=>{
    const content=['正文 '+id,...Array.from({length:35},(_,i)=>'第 '+(i+1)+' 段 · 此处为合成的已保存人工内容，用于真实选中记录和阅读滚动测试。'),'正文末尾 '+id].join('\n');
    const record={schema:'archeaxis.teaching-record/v2',record_id:id,kind,knowledge_id:'knowledge_actual_v1',knowledge_version:'knowledge_actual_v1',course_id:null,parent_id,purpose:'目的 '+id,scope:'personal',privacy:'local_only',content,feedback_class:null,assessment_id:null,rubric_version:null,assisted:false,producer_kind:'human_authored'};
    const digest=[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(content)))].map(n=>n.toString(16).padStart(2,'0')).join('');
    return {record,content_sha256:digest,withdrawn:false,scoring_status:'not_scored'};
  }));
  window.__TAURI__.core.invoke=async(command,request)=>{
    if(command!=='core_command')return prev(command,request);
    const op=request?.request?.operation,p=request?.request?.payload??{};
    const writes=['teaching_create','teaching_withdraw','teaching_import','document_create','document_draft','job_execute'];
    if(writes.includes(op)||op?.startsWith('model_')&&/create|write|generate|run|request|put/.test(op)){
      log.push({operation:op,status:409,supplemental:true,unmodeled:true,fixture:'SELECTED_TEACHING_READ_ONLY'});return {status:409,body:{error:'SELECTED_TEACHING_READ_ONLY'}};
    }
    if(op==='teaching_list'&&!p.cursor){log.push({operation:op,status:200,supplemental:true,unmodeled:false,fixture:'declared saved teaching records'});return {status:200,body:{items:await records,next_cursor:null}};}
    if(op==='teaching_get'){
      const row=(await records).find(row=>row.record.record_id===p.record_id);
      log.push({operation:op,status:row?200:404,supplemental:true,unmodeled:!row,identity:p.record_id,fixture:'declared saved teaching record readback'});
      return row?{status:200,body:row}:{status:404,body:{error:'UNDECLARED_TEACHING_RECORD'}};
    }
    return prev(command,request);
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
 assert scene['route']==case.get('view_route',case['page']) and scene['viewport']==case['viewport'] and scene['style']==case.get('style','sideglass') and scene['theme']==case['theme']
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


READER_INSETS="""n=>{
 const read=e=>{if(!e)return null;const s=getComputedStyle(e);return {rect:e.getBoundingClientRect().toJSON(),padding:[s.paddingTop,s.paddingRight,s.paddingBottom,s.paddingLeft].map(parseFloat),background:s.backgroundColor,image:s.backgroundImage,border:[s.borderTopWidth,s.borderRightWidth,s.borderBottomWidth,s.borderLeftWidth].map(parseFloat),shadow:s.boxShadow,position:s.position,overflowY:s.overflowY,client:e.clientHeight,height:e.scrollHeight,top:e.scrollTop}};
 const left=n.querySelector('.stitch-reader-spread'),right=n.querySelector('.stitch-reader-details');
 const body=left?.querySelector('[data-business-scroll-owner="reader-body"],[data-business-scroll-owner="history-body"]'),inspector=right?.querySelector('[data-business-scroll-owner="reader-inspector"]:not([hidden]),[data-business-scroll-owner="history-inspector"]:not([hidden])');
 const heading=right?.querySelector(':scope > .reader-inspector-title'),context=n.querySelector(':scope > .reader-business-context'),compact=n.querySelector(':scope > .reader-business-context > .stitch-reader-heading,:scope > .stitch-reader-heading');
 const preview=body?.querySelector('.stitch-reader-original'),article=preview?.querySelector('.original-derived-pane'),source=article?.querySelector(':scope > pre'),sourceHeader=article?.querySelector(':scope > header');
 const delta=(p,c)=>p&&c?[c.top-p.top,p.right-c.right,p.bottom-c.bottom,c.left-p.left]:null;
 return {left:read(left),right:read(right),body:read(body),inspector:read(inspector),heading:read(heading),
  leftInset:delta(left?.getBoundingClientRect(),body?.getBoundingClientRect()),rightInset:delta(right?.getBoundingClientRect(),inspector?.getBoundingClientRect()),
  readerPurpose:n.dataset.stitchLibrary,context:read(context),contextPage:read(context?.querySelector('[data-sideglass-stage-header]')),contextTools:read(context?.querySelector('.stitch-reader-toolbar')),contextExtraOptical:!!context?.querySelector('[data-business-glass-frame],.optical-film'),
  title:compact?.querySelector(':scope > h2')?.getBoundingClientRect().toJSON()??null,meta:compact?.querySelector(':scope > .tide-reader-meta')?.getBoundingClientRect().toJSON()??null,
  duplicateEyebrow:!!compact?.querySelector('.stitch-library-eyebrow'),preview:read(preview),previewArticle:read(article),source:read(source),sourceHeader:read(sourceHeader)};
}"""
def reader_insets(reader,linked=False):
 m=reader.evaluate(READER_INSETS)
 assert m['left'] and m['right'] and m['body'] and m['inspector'] and m['heading'],m
 assert all(all(11.5<=v<=21 for v in m[k]['padding']) for k in ('left','right')),m
 assert all(min(m[k])>=11.5 for k in ('leftInset','rightInset')),m
 assert m['heading']['rect']['bottom']<=m['inspector']['rect']['top']+1,m
 assert all(m[k]['overflowY'] in ('auto','scroll') and m[k]['client']>0 for k in ('body','inspector')),m
 if m['readerPurpose']=='reader':
  assert m['context'] and m['contextPage'] and m['contextTools'] and not m['contextExtraOptical'],m
  ctx=m['context']['rect'];left=m['left']['rect'];right=m['right']['rect']
  assert abs(ctx['left']-left['left'])<=1 and abs(ctx['right']-right['right'])<=1 and ctx['bottom']<=left['top']+1,m
  assert m['context']['background'] not in ('transparent','rgba(0, 0, 0, 0)') or m['context']['image']!='none',m
  assert all(ctx['top']<=m[key]['rect']['top'] and m[key]['rect']['bottom']<=ctx['bottom'] for key in ('contextPage','contextTools')),m
 if linked:
  assert m['title'] and m['meta'] and not m['duplicateEyebrow'],m
  assert max(m['title']['top'],m['meta']['top'])<min(m['title']['bottom'],m['meta']['bottom']),m
 if m['preview']:
  for k in ('preview','previewArticle'):
   assert m[k]['background'] in ('transparent','rgba(0, 0, 0, 0)') and max(m[k]['border'])==0 and m[k]['shadow']=='none',m
  assert m['sourceHeader']['position']=='static' and m['source'] and m['source']['background'] not in ('transparent','rgba(0, 0, 0, 0)'),m
 return m

def reader_wheel_fraction(page,owner,fraction,required=False):
 def state():
  return owner.evaluate("""n=>{const r=n.getBoundingClientRect();return {top:n.scrollTop,max:n.scrollHeight-n.clientHeight,client:n.clientHeight,rect:r.toJSON()}}""")
 start=state()
 if start['max']<=2:
  if required:raise AssertionError('declared long reader owner did not actually overflow: '+str(start))
  return {'status':'NO_OVERFLOW_NEEDED','before':start,'after':start}
 moves=[]
 for _ in range(12):
  before=state();goal=before['max']*fraction;delta=goal-before['top']
  if abs(delta)<=5:break
  point=owner.evaluate("""n=>{
    const r=n.getBoundingClientRect(),possible=[];
    for(const x of [r.right-5,r.left+5,r.left+r.width*.15,r.left+r.width*.4])for(const y of [r.top+r.height*.35,r.top+r.height*.7,r.top+r.height*.5]){
      if(x<0||y<0||x>=innerWidth||y>=innerHeight)continue;
      const hit=document.elementFromPoint(x,y);if(!hit||!n.contains(hit))continue;
      let receiver=hit;for(;receiver;receiver=receiver.parentElement){const s=getComputedStyle(receiver);if(/auto|scroll/.test(s.overflowY)&&receiver.scrollHeight>receiver.clientHeight+2)break;}
      if(receiver===n)possible.push({x,y,tag:hit.tagName,owner:n.dataset.businessScrollOwner});
    }
    return possible[0]??null;
  }""")
  assert point,{'before':before,'reason':'no real wheel point for independent reader owner'}
  page.mouse.move(point['x'],point['y']);page.mouse.wheel(0,max(-1600,min(1600,delta)));page.wait_for_timeout(140)
  moves.append({'receiver':point,'delta':delta,'before':before,'after':state()})
 finish=state();assert abs(finish['max']*fraction-finish['top'])<=6,{'goal':fraction,'before':start,'after':finish,'moves':moves}
 return {'status':'EXPOSED','fraction':fraction,'before':start,'moves':moves,'after':finish}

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
   inset=reader_insets(reader)
   shoot('opened-fixed-paper',{'paper':board_rect(page,'.stitch-reader-spread'),'visible_text':expected,'read_only_history':False,'material':material,'ordinary_batch_absent':True,'inset':inset})
   if case.get('long_reader'):
    ordinary_scroll=reader.locator('[data-business-scroll-owner="reader-inspector"]:visible')
    ordinary_end=reader_wheel_fraction(page,ordinary_scroll,1)
    ordinary_last=ordinary_scroll.get_by_text('围绕此文档提问',exact=True)
    ordinary_access=user_scroll_target(page,ordinary_last)
    shoot('ordinary-inspector-last',{'scroll':ordinary_end,'control':ordinary_access,'inset':reader_insets(reader)})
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
   if case['viewport'][0]==1280 or case.get('long_reader'):
    raw=page.locator('.p03-reader-aux .reader-batch-tools');raw.wait_for()
    if case.get('long_reader'):
     shoot('fixed-raw-member-first',{'scope':'actual standalone fixed original and paginated stored note'})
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
   linked_inset=reader_insets(linked,True)
   if case.get('long_reader'):
    original_toggle=linked.get_by_role('button',name='原件',exact=True)
    assert original_toggle.get_attribute('aria-pressed')=='false','explicit open of the stored note unexpectedly auto-opened the original preview'
    assert linked.get_by_role('article',name='原件预览',exact=True).count()==0
    body_owner=linked.locator('[data-business-scroll-owner="reader-body"]:visible')
    detail_owner=linked.locator('[data-business-scroll-owner="reader-inspector"]:visible')
    first_body=reader_wheel_fraction(page,body_owner,0,True)
    first_detail=reader_wheel_fraction(page,detail_owner,0)
    shoot('linked-document-first-original-closed',{'left':first_body,'right':first_detail,'inset':reader_insets(linked,True)})
    original_toggle.click()
    preview=linked.get_by_role('article',name='原件预览',exact=True);preview.wait_for()
    preview.get_by_text('来源：notes/note.md · 文档第 1 版',exact=True).wait_for()
    assert preview.get_by_role('button',name='查看诊断：关联原件身份',exact=True).count()==1
    source=preview.get_by_label('并排原件正文',exact=True);source.wait_for()
    assert 'Original [[image.svg]]' in source.inner_text() and 'Original section 55' in source.inner_text()
    head=linked.locator('.reader-inspector-title').bounding_box()
    for fraction,label in ((0,'first'),(.5,'middle'),(1,'last')):
     left_move=reader_wheel_fraction(page,body_owner,fraction,True)
     right_move=reader_wheel_fraction(page,detail_owner,fraction)
     assert abs(linked.locator('.reader-inspector-title').bounding_box()['y']-head['y'])<=1,'inspector title scrolled into content'
     shoot('linked-preview-'+label,{'left':left_move,'right':right_move,'actual_fixed_original':True,'inset':reader_insets(linked,True)})
    left_last=body_owner.get_by_role('button',name='解析原件并整理为知识候选',exact=True)
    right_last=detail_owner.get_by_text('围绕此文档提问',exact=True)
    left_access=user_scroll_target(page,left_last);right_access=user_scroll_target(page,right_last)
    assert left_access['after']['whole'] and left_access['after']['hit'] and right_access['after']['whole'] and right_access['after']['hit']
    shoot('linked-last-controls-hit',{'left':left_access,'right':right_access,'inset':reader_insets(linked,True)})
    original_toggle.click()
    assert not preview.is_visible()
    assert batch.count()==1 and batch.is_visible()
    reader_insets(linked,True)
    shoot('linked-original-closed-preserved',{'scope':'same fixed document and batch after explicit close','inset':reader_insets(linked,True)})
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
   version_view=page.get_by_role('region',name='文档版本视图',exact=True)
   current_owner=version_view.locator('[data-business-scroll-owner="history-body"]:visible')
   history_owner=version_view.locator('[data-business-scroll-owner="history-inspector"]:visible')
   assert current_owner.count()==1 and history_owner.count()==1
   assert expected in paper.inner_text()
   inset=reader_insets(version_view,True)
   old=page.get_by_role('button',name='只读查看第 1 版',exact=True)
   if not old.is_visible():exact_button(page,'版本').click()
   old.wait_for();old_access=user_scroll_target(page,old)
   assert old_access['after']['whole'] and old_access['after']['hit']
   shoot('history-open-version-button-complete',{'inset':inset,'access':old_access})
   old.click()
   history=page.get_by_role('region',name='历史版本详情',exact=True)
   history.wait_for()
   if '绑定历史正文 1 v1' not in history.inner_text():raise AssertionError('fixed historical v1 text mismatch')
   assert expected in paper.inner_text()
   shoot('opened-historical-v1',{'paper':board_rect(page,'.stitch-reader-spread'),'visible_text':'绑定历史正文 1 v1','read_only_history':True,'current_v2_preserved':expected,'inset':reader_insets(version_view,True)})
   title=version_view.locator('.reader-inspector-title');title_rect=title.bounding_box()
   before_left=current_owner.evaluate('n=>n.scrollTop')
   for fraction,label in ((0,'first'),(.5,'middle'),(1,'last')):
    moved=reader_wheel_fraction(page,history_owner,fraction)
    assert abs(title.bounding_box()['y']-title_rect['y'])<=1,'history title moved with inner content'
    assert current_owner.evaluate('n=>n.scrollTop')==before_left,'history scroll moved current-version pane'
    assert expected in paper.inner_text(),'current saved V2 replaced'
    assert '绑定历史正文 1 v1' in history.inner_text(),'fixed older V1 was replaced'
    shoot('historical-'+label+'-inset',{'history_scroll':moved,'inset':reader_insets(version_view,True)})
   close=history.get_by_role('button',name='关闭历史详情',exact=True)
   close_access=user_scroll_target(page,close)
   assert close_access['after']['whole'] and close_access['after']['hit']
   shoot('historical-last-close-complete',{'access':close_access,'inset':reader_insets(version_view,True)})
   close.press('Tab');page.keyboard.press('Shift+Tab')
   assert close.evaluate('n=>document.activeElement===n'),'historical close not keyboard reachable'
   close.press('Enter');assert not history.is_visible()
   assert expected in paper.inner_text()
   exact_button(page,'属性与引用').click()
   assert title.evaluate('n=>document.activeElement===n') and history_owner.evaluate('n=>n.scrollTop')<=1
   shoot('historical-closed-current-retained',{'inset':reader_insets(version_view,True),'current_v2_preserved':expected,'properties_keyboard_focus':True,'no_history_mutation':True})
 elif p in ('08','09','10'):
  record,kind={'08':('material-goal','需求'),'09':('material-plan','表达方案'),'10':('material-delivery','交付')}[p]
  card=page.locator('.sideglass-teaching-body details.stitch-teaching-card.stitch-teaching-history')
  card.wait_for()
  if card.get_attribute('open') is None:card.locator(':scope > summary').click()
  selection=card.get_by_role('button',name=f'{kind} · 目的 {record}',exact=True)
  access=user_scroll_target(page,selection);selection.click()
  article=page.get_by_role('article',name='已保存内容记录',exact=True);article.wait_for()
  assert page.locator('.sideglass-teaching-body[data-glass-surface=pane] .stitch-teaching-selected > article:visible').count()==1
  assert f'正文 {record}' in article.inner_text() and f'正文末尾 {record}' in article.inner_text()
  assert '记录有效，不计分' in article.inner_text()
  material=article.evaluate("""n=>{
    const surface=n.closest('.sideglass-teaching-body'),card=surface?.querySelector('details.stitch-teaching-card.stitch-teaching-history');
    const read=e=>{const s=getComputedStyle(e);return {color:s.backgroundColor,image:s.backgroundImage,shadow:s.boxShadow,filter:s.backdropFilter,radius:parseFloat(s.borderTopLeftRadius),rect:e.getBoundingClientRect().toJSON()}};
    return {article:read(n),history:read(card),contained:getComputedStyle(n).getPropertyValue('--sideglass-contained-panel').trim(),surface:surface.dataset.glassSurface,extraOptical:n.querySelector('[data-glass-surface=pane],[data-glass-surface=sidebar],[data-business-glass-frame=peer],.optical-film')!==null};
  }""")
  assert material['surface']=='pane' and not material['extraOptical'],material
  assert material['article']['rect']['width']>100 and material['article']['rect']['height']>100,material
  assert all(material['article'][key]==material['history'][key] for key in ('color','image','shadow','filter')),material
  assert material['article']['shadow']=='none' and material['article']['filter']=='none',material
  if case['style']=='sideglass':assert material['article']['radius']>=12,material
  owner=page.get_by_role('region',name='教学任务与记录',exact=True)
  assert owner.count()==1 and owner.evaluate('n=>n.scrollHeight>n.clientHeight+2'),'long selected teaching record must really scroll'
  heading=article.get_by_role('heading',name=f'{kind} · 目的 {record}',exact=True)
  start_access=user_scroll_target(page,heading)
  shoot('selected-fixed-teaching-record-first',{'identity':record,'material':material,'selection_access':access,'first_heading_access':start_access})
  # Do not execute withdrawal or create any content. The actual long last
  # paragraph and its existing final command must be independently reachable.
  last=article.get_by_role('button',name='审阅撤回记录',exact=True)
  action_access=user_scroll_target(page,last)
  assert action_access['after']['hit'] and action_access['after']['whole']
  shoot('selected-fixed-teaching-record-last-action',{'identity':record,'access':action_access,'material':material})
  tail_js="""(n,tail)=>{
    const element=[...n.querySelectorAll(':scope > p')].find(p=>p.textContent.includes(tail));if(!element)return null;
    const walker=document.createTreeWalker(element,NodeFilter.SHOW_TEXT);let node;while(node=walker.nextNode())if(node.data.includes(tail))break;
    if(!node)return null;const index=node.data.lastIndexOf(tail),range=document.createRange();range.setStart(node,index);range.setEnd(node,index+tail.length);
    const r=range.getBoundingClientRect();let top=0,bottom=innerHeight,left=0,right=innerWidth;
    for(let e=element;e;e=e.parentElement){const s=getComputedStyle(e),b=e.getBoundingClientRect();if(/auto|scroll|hidden|clip/.test(s.overflowY)){top=Math.max(top,b.top+e.clientTop);bottom=Math.min(bottom,b.top+e.clientTop+e.clientHeight)}if(/auto|scroll|hidden|clip/.test(s.overflowX)){left=Math.max(left,b.left+e.clientLeft);right=Math.min(right,b.left+e.clientLeft+e.clientWidth)}}
    const hit=document.elementFromPoint((r.left+r.right)/2,(r.top+r.bottom)/2);
    return {rect:r.toJSON(),clip:{top,bottom,left,right},whole:r.top>=top-1&&r.bottom<=bottom+1&&r.left>=left-1&&r.right<=right+1,hit:!!hit&&element.contains(hit)};
  }"""
  tail=article.evaluate(tail_js,f'正文末尾 {record}')
  if tail and not(tail['whole'] and tail['hit']):
   scroll=owner.evaluate('n=>({top:n.scrollTop,max:n.scrollHeight-n.clientHeight})')
   delta=tail['rect']['bottom']-tail['clip']['bottom']+24 if tail['rect']['bottom']>tail['clip']['bottom'] else tail['rect']['top']-tail['clip']['top']-24
   fraction=max(0,min(1,(scroll['top']+delta)/max(1,scroll['max'])))
   reader_wheel_fraction(page,owner,fraction,True)
   tail=article.evaluate(tail_js,f'正文末尾 {record}')
  assert tail and tail['whole'] and tail['hit'],tail
  shoot('selected-fixed-teaching-record-last-text',{'identity':record,'tail':tail,'no_write_or_score':True})
  calls=[x for shot in case['shots'] for x in shot['scene']['fixture']]+page.evaluate('window.__AAOS_VISUAL_MATRIX_LOG__??[]')
  gets=[x for x in calls if x.get('operation')=='teaching_get']
  assert len(gets)==1 and gets[0].get('identity')==record and gets[0].get('status')==200,gets
  assert not any(x.get('operation') in ('teaching_create','teaching_withdraw','teaching_import','document_create','document_draft','job_execute') or x.get('fixture')=='SELECTED_TEACHING_READ_ONLY' for x in calls),calls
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
  # At the natural first overview, before any corrective scroll or complete
  # question action, the one real editor and its label must be on the screen.
  question=q.evaluate(TARGET_STATE)
  question_layout=q.evaluate("""n=>{
    const owner=n.closest('.research-stage-content'),label=n.closest('label'),orbit=owner?.querySelector('.orbit-research');
    const a=n.getBoundingClientRect(),l=label?.getBoundingClientRect(),r=owner?.getBoundingClientRect();
    const top=r.top+owner.clientTop,bottom=top+owner.clientHeight,left=r.left+owner.clientLeft,right=left+owner.clientWidth;
    const contains=b=>b&&b.top>=top-1&&b.bottom<=bottom+1&&b.left>=left-1&&b.right<=right+1;
    return {owner:r.toJSON(),ownerScroll:owner.scrollTop,question:a.toJSON(),label:l?.toJSON(),inside:contains(a)&&contains(l),beforeOrbit:!!orbit&&!!(n.compareDocumentPosition(orbit)&Node.DOCUMENT_POSITION_FOLLOWING),editorCount:owner.querySelectorAll('textarea[aria-label=研究问题]').length};
  }""")
  assert q.count()==1 and question_layout['editorCount']==1 and question_layout['beforeOrbit'] and question_layout['inside'] and question['whole'] and question['hit'],{'actual':question,'layout':question_layout}
  shoot('opened-research-question',{'question':q.input_value(),'actual_initial':question,'layout':question_layout,'no_prescroll':True})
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
  # The same fixed two-material case must keep its real draft status and
  # primary actions outside the inner scroll body at every actual position.
  stage=page.get_by_role('region',name='当前研究内容',exact=True);stage.wait_for()
  bar=editor.locator('.research-main-column > .research-save-bar:visible')
  state=bar.get_by_role('status',name='研究草稿状态',exact=True)
  assert bar.count()==1 and state.is_visible() and stage.get_by_role('status',name='研究草稿状态').count()==0
  footer0=bar.bounding_box()
  right_owner=related.locator('.tide-original-scroll:visible')
  assert right_owner.count()==1
  right0=right_owner.evaluate('n=>n.scrollTop')
  outer0=page.evaluate('({y:scrollY,x:scrollX})')
  def scroll_receipt():
   measured=stage.evaluate("""n=>({rect:n.getBoundingClientRect().toJSON(),top:n.scrollTop,height:n.scrollHeight,client:n.clientHeight,overflow:getComputedStyle(n).overflowY})""")
   footer=bar.bounding_box();status=state.bounding_box()
   assert measured['rect']['bottom']<=footer['y']-1 and status['y']>=footer['y']-1 and status['y']+status['height']<=footer['y']+footer['height']+1,(measured,footer,status)
   assert all(abs(footer[k]-footer0[k])<=1 for k in ('x','y','width','height')),(footer0,footer)
   assert right_owner.evaluate('n=>n.scrollTop')==right0 and page.evaluate('({y:scrollY,x:scrollX})')==outer0
   buttons=[]
   for button in bar.get_by_role('button').all():
    measured_button=button.evaluate(TARGET_STATE)
    assert measured_button['whole'] and measured_button['hit'],measured_button
    buttons.append(measured_button)
   assert any('保存研究草稿' in x['text'] for x in buttons),buttons
   assert any('草稿预览' in x['text'] for x in buttons),buttons
   return {'stage':measured,'footer':footer,'status':status,'right_scrollTop':right0,'outer_scroll':outer0,'visible_footer_controls':buttons}
  shoot('research-current-status-and-footer',scroll_receipt())
  stage.focus();stage.press('Home')
  page.wait_for_function("document.querySelector('[aria-label=当前研究内容]')?.scrollTop<=1")
  shoot('research-body-start-state-and-footer',scroll_receipt())
  target=second.get_by_role('button',name='删除材料 2',exact=True)
  target_access=user_scroll_target(page,target)
  assert target_access['after']['whole'] and target_access['after']['hit']
  shoot('research-selected-material-bottom-action-visible',{'access':target_access,'layout':scroll_receipt()})
  stage.focus();stage.press('End')
  page.wait_for_function("(()=>{const n=document.querySelector('[aria-label=当前研究内容]');return n&&n.scrollTop>=n.scrollHeight-n.clientHeight-2})()")
  last=stage.locator('details.research-document-tools > summary')
  assert last.count()==1
  last_state=last.evaluate(TARGET_STATE)
  assert last_state['whole'] and last_state['hit'],last_state
  shoot('research-body-end-all-actions-visible',{'last':last_state,'layout':scroll_receipt()})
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
  # Existing two-node local draft; read-only visual checks of its actual
  # independent inspector, not a new canvas state or any saved mutation.
  inspector=board.get_by_role('complementary',name='当前节点属性与连线',exact=True)
  canvas_owner=board.get_by_role('region',name='画布滚动区域',exact=True)
  initial_canvas=canvas_owner.evaluate('n=>({x:n.scrollLeft,y:n.scrollTop,rect:n.getBoundingClientRect().toJSON()})')
  first=inspector.locator('.expression-picker')
  first_access=user_scroll_target(page,first)
  assert first_access['after']['whole'] and first_access['after']['hit']
  assert inspector.get_by_label('当前节点',exact=True).evaluate(TARGET_STATE)['whole']
  shoot('canvas-inspector-current-node-complete',{'access':first_access,'canvas':initial_canvas})
  last=inspector.get_by_role('button',name='删除连线 1',exact=True)
  last_access=user_scroll_target(page,last)
  assert last_access['after']['whole'] and last_access['after']['hit']
  edge=inspector.get_by_label('连线文字 1',exact=True)
  assert edge.input_value()=='合成证据关系'
  assert canvas_owner.evaluate('n=>({x:n.scrollLeft,y:n.scrollTop,rect:n.getBoundingClientRect().toJSON()})')==initial_canvas,'inspection scroll moved actual canvas'
  assert board.locator('.expression-node').count()==2 and board.locator('.expression-edge-label').count()==1
  shoot('canvas-inspector-last-edge-control-complete',{'access':last_access,'actual_fixed_label':edge.input_value(),'no_delete':True})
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
   # Safe keyboard disclosure in the existing external-appearance owner.
   # Opening must reveal a real first guide item, not just the summary or a
   # clipped edge. Preserve the user's summary focus, frame and outer scroll.
   guide=target.locator('xpath=..')
   owner=page.locator('.appearance-preference-scroll:visible')
   assert owner.count()==1
   guide_js="""n=>{
     const owner=n.closest('.appearance-preference-scroll'),li=n.querySelector('ol.usage-guide-steps > li'),summary=n.querySelector(':scope > summary');
     const r=owner.getBoundingClientRect(),a=li.getBoundingClientRect(),b=summary.getBoundingClientRect(),top=r.top+owner.clientTop,bottom=top+owner.clientHeight;
     const ancestors=[];for(let e=owner.parentElement;e;e=e.parentElement)ancestors.push({top:e.scrollTop,left:e.scrollLeft});
     return {open:n.open,focus:document.activeElement===summary,summary:b.toJSON(),first:a.toJSON(),firstWhole:a.height>0&&a.top>=top-1&&a.bottom<=bottom+1&&a.left>=r.left+owner.clientLeft-1&&a.right<=r.left+owner.clientLeft+owner.clientWidth+1,owner:r.toJSON(),scrollTop:owner.scrollTop,scrollMax:owner.scrollHeight-owner.clientHeight,ancestors,page:[scrollX,scrollY]};
   }"""
   initial=guide.evaluate(guide_js)
   target.press('Enter');assert guide.get_attribute('open') is not None
   first=guide.locator('ol.usage-guide-steps > li').first;first.wait_for(state='visible')
   page.wait_for_function("""()=>{
     const o=document.querySelector('.appearance-preference-scroll'),d=o?.querySelector('.usage-guide-reference[open]'),li=d?.querySelector('ol.usage-guide-steps > li'),summary=d?.querySelector(':scope > summary');
     if(!o||!li||!summary)return false;const r=o.getBoundingClientRect(),a=li.getBoundingClientRect(),top=r.top+o.clientTop;
     return a.height>0&&a.top>=top-1&&a.bottom<=top+o.clientHeight+1&&a.left>=r.left+o.clientLeft-1&&a.right<=r.left+o.clientLeft+o.clientWidth+1&&document.activeElement===summary;
   }""")
   expanded=guide.evaluate(guide_js)
   assert expanded['firstWhole'] and expanded['focus'] and expanded['page']==initial['page'] and expanded['ancestors']==initial['ancestors'],(initial,expanded)
   assert all(abs(expanded['owner'][k]-initial['owner'][k])<=1 for k in ('x','y','width','height')),(initial,expanded)
   shoot('guide-keyboard-expanded',{'focused':expanded['focus'],'initial':initial,'expanded':expanded,'first_text':first.inner_text()})
   target.press('Enter');assert guide.get_attribute('open') is None
   closed=guide.evaluate(guide_js)
   assert closed['focus'] and closed['page']==initial['page'] and closed['ancestors']==initial['ancestors'],(initial,closed)
   assert abs(closed['scrollTop']-min(expanded['scrollTop'],closed['scrollMax']))<=2,(expanded,closed)
   shoot('guide-keyboard-closed-no-outer-jump',{'before':expanded,'closed':closed})
   jump=exact_button(page,'编辑背景与配色');assert jump.is_visible()
   jump.click()
   assert page.evaluate("document.activeElement?.matches('.appearance-background-destination')")
   last=page.get_by_role('button',name='选择本机背景图',exact=True)
   if last.count()==1:
    trace=user_scroll_target(page,last);shoot('background-choice-reachable',trace)
  elif p=='16':
   details=target.locator('xpath=..')
   host_js="""n=>{
     const owner=n.closest('.dock-business-host'),summary=n.querySelector(':scope > summary'),r=owner.getBoundingClientRect();const outer=[];
     for(let e=owner.parentElement;e;e=e.parentElement)outer.push([e.scrollTop,e.scrollLeft]);
     return {owner:r.toJSON(),top:owner.scrollTop,max:owner.scrollHeight-owner.clientHeight,client:owner.clientHeight,focus:document.activeElement===summary,outer,page:[scrollX,scrollY]};
   }"""
   initial=details.evaluate(host_js)
   target.press('Enter');assert details.get_attribute('open') is not None
   first=details.get_by_role('button',name='预览跨项目引用',exact=True);first.wait_for(state='visible')
   # Wait for the actual disclosure's bounded reveal. Do not use a test scroll
   # to repair the exact old clipped-first-button failure.
   for _ in range(20):
    first_state=first.evaluate(TARGET_STATE);summary_state=target.evaluate(TARGET_STATE);expanded=details.evaluate(host_js)
    if first_state['whole'] and first_state['hit'] and summary_state['whole'] and expanded['focus']:break
    page.wait_for_timeout(50)
   edges=first.evaluate("""n=>{const r=n.getBoundingClientRect(),x=(r.left+r.right)/2;return [r.top+2,r.bottom-2].map(y=>{const h=document.elementFromPoint(x,y);return !!h&&(h===n||n.contains(h))})}""")
   assert first_state['whole'] and first_state['hit'] and all(edges) and summary_state['whole'] and expanded['focus'],{'first':first_state,'summary':summary_state,'edges':edges,'owner':expanded}
   assert expanded['outer']==initial['outer'] and expanded['page']==initial['page'] and all(abs(expanded['owner'][k]-initial['owner'][k])<=1 for k in ('x','y','width','height')),(initial,expanded)
   shoot('handoff-keyboard-expanded',{'focused':True,'first_button':first_state,'summary':summary_state,'edge_hit':edges,'initial_owner':initial,'expanded_owner':expanded,'no_prescroll':True})
   target.press('Enter');assert details.get_attribute('open') is None
   closed=details.evaluate(host_js)
   assert closed['focus'] and closed['outer']==initial['outer'] and closed['page']==initial['page'] and abs(closed['top']-min(expanded['top'],closed['max']))<=2,(initial,expanded,closed)
   assert target.evaluate(TARGET_STATE)['whole']
   shoot('handoff-keyboard-closed',{'closed_owner':closed,'no_action_or_write':True})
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
  specs=[(vp,'white',p,'sideglass',False) for vp in a0.DESKTOP_MATRIX for p in ('03','04','05','16','17','19','20','21')]
  specs += [(vp,'black','19','sideglass',False) for vp in a0.DESKTOP_MATRIX if vp[1]==1920]
  # Keep all original nineteen cases and their exact short fixture.
  specs += [(vp,'black','05','sideglass',False) for vp in a0.DESKTOP_MATRIX]
  # Eight independently declared long P03 contexts: both official sizes,
  # both approved appearances and themes, raw -> saved document -> preview.
  specs += [(vp,theme,'03',style,True) for vp in a0.DESKTOP_MATRIX for theme in ('white','black') for style in ('sideglass','classic-flat')]
  # Preserve existing white/glass P20; the remaining six actual combinations
  # verify the same fixed history identity, independent scroll and final action.
  specs += [(vp,theme,'20',style,False) for vp in a0.DESKTOP_MATRIX for theme,style in (('black','sideglass'),('white','classic-flat'),('black','classic-flat'))]
  # Selected teaching record states: real readback in each existing role at
  # default and full-screen sizes, with both materials and both themes.
  specs += [(vp,theme,pid,style,False) for vp in a0.DESKTOP_MATRIX for pid in ('08','09','10') for theme,style in ((('white','sideglass'),('black','classic-flat')) if vp[1]==1280 else (('black','sideglass'),))]
  report['teaching_fixture_sha256']=shared.sha((stub+TEACHING_FIXTURE).encode())
  teaching_init=init.replace(stub,stub+TEACHING_FIXTURE,1)
  report['p03_long_fixture_sha256']=shared.sha((stub+LONG_BATCH_FIXTURE).encode())
  assert LONG_BATCH_FIXTURE!=BATCH_FIXTURE and "'fixed note'" not in LONG_BATCH_FIXTURE and "Original section" in LONG_BATCH_FIXTURE and "const passages=" in LONG_BATCH_FIXTURE and "body=true?" in LONG_BATCH_FIXTURE,'long fixture was not exactly expanded'
  long_init=init.replace(stub,stub+LONG_BATCH_FIXTURE,1)
  report['expected_cases']=len(specs)
  with a0.serve_frontend(dist) as frontend,sync_playwright() as pw:
   report['frontend']=frontend;browser=pw.chromium.launch(headless=True);report['chromium']=browser.version
   try:
    for vp,theme,pid,style,long_reader in specs:
     _,w,h,_=vp
     case={'id':f'P{pid}-{w}x{h}-{theme}'+(f'-long-{style}' if long_reader else '-'+style if style!='sideglass' else ''),'page':pid,'viewport':[w,h],'theme':theme,'style':style,'long_reader':long_reader,'shots':[],'browser_errors':[],'status':'FAILED'}
     errors=case['browser_errors'];page=None
     ctx=browser.new_context(**a0.viewport_options(vp),reduced_motion='reduce',service_workers='block')
     try:
      ctx.add_init_script(long_init if long_reader else p03_init if pid=='03' else teaching_init if pid in ('08','09','10') else init);ctx.route('**/*',lambda route:a0.route_fixture_request(route,errors));ctx.route_web_socket('**/*',lambda _:None)
      page=ctx.new_page();page.set_default_timeout(8000);page.on('pageerror',lambda e:errors.append(str(e)));page.on('console',lambda m:errors.append(m.text) if m.type=='error' else None)
      page.goto(a0.URL,wait_until='networkidle')
      actual=page.evaluate("""async () => ({origin:location.origin,secure:isSecureContext,sha:[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('AAOS-deep-visual')))].map(n=>n.toString(16).padStart(2,'0')).join('')})""")
      if actual!={'origin':a0.URL,'secure':True,'sha':shared.sha(b'AAOS-deep-visual')}:raise RuntimeError('actual secure loopback native SHA failed')
      a0.pause_first_use_guide(page);shared.theme_and_style(page,a0,theme,style);shared.close_utility(page)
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
