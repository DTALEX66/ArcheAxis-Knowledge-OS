import { documentDisplayTitle } from "../presentation/documentDisplayTitle";
import {useEffect,useRef,useState} from "react";
import {useDraftOwner} from "../workspace/draftProtection";
import {useDraftRecoverySource} from "../workspace/draftRecovery";
import {coreCommand} from "../api/core";
import type {DocumentDto,DocumentSummaryDto,IngestBatchDto,IngestRelationsDto,IngestRelationsLinkDto,IngestRelationsApplyInput,RelationProjectionDto} from "../api/generated/core-contract";
import {conversionIncomplete,freezeRelations,markdownMember,readRelationBatch,selectedFragments,verifyRelationReceipt,type FolderMemberSelection,type RelationAttempt} from "../presentation/ingestRelations";
import {failureMessage} from "../presentation/labels";
import {RawReceiptButton} from "./DiagnosticConsole";
import { diagnosticFailurePayload } from "../presentation/diagnostics";

const linkReasons:Record<NonNullable<IngestRelationsLinkDto["reason"]>,string>={
 external_reference_not_followed:"外部链接未自动访问；请核对地址，按需手动打开。",
 unsafe_or_unsupported_target:"目标地址不安全或当前不支持，未建立关联；请检查目标，不要绕过保护。",
 ambiguous_target:"有多个可能目标，未自动选择；请核对并明确选择目标。",
 missing_target:"未找到目标；请先导入缺少的资料，再核对关联。",
 fragment_resolution_not_supported:"标题或段落位置尚不能自动确定；请先选择对应的已保存文档，再手动核对标题或段落位置。",
 target_binding_required:"尚未选择对应目标；请在链接目标中明确选择。",
 note_document_binding_required:"目标笔记尚未关联到已保存文档；请先创建或选择对应文档。",
 embed_rendering_not_supported:"当前不支持在正文中直接显示；附件原件与引用信息保留，可单独打开查看。",
 embed_presentation_requested:"已记录在正文中显示的请求；请打开对应固定版本核对实际显示效果。",
};
function linkStatusLabel(status:IngestRelationsLinkDto["status"]){return status==="resolved_reference"?"已建立固定引用":status==="unresolved"?"尚未关联":"关联结果待确认";}

const MEMBERS_PER_PAGE = 8;
type BatchMember = IngestBatchDto["members"][number];
type ChosenTarget = IngestRelationsApplyInput["targets"][number];

function TargetSelect({ member, documents, choice, disabled, onChoose }: {
  member: BatchMember;
  documents: DocumentSummaryDto[];
  choice?: ChosenTarget;
  disabled: boolean;
  onChoose: (value?: ChosenTarget) => void;
}) {
  const note = markdownMember(member);
  const available = note ? documents.filter(doc => doc.source_id === member.source_id &&
    doc.source_revision === member.source_revision) : [];
  const pinned = choice?.document;
  const older = pinned && !available.some(doc => doc.document_id === pinned.document_id &&
    doc.version === pinned.version && doc.content_sha256 === pinned.content_sha256);
  const value = older ? "previous-version" : pinned?.document_id ?? (choice ? "source" : "");
  function change(id: string) {
    if (!id) { onChoose(); return; }
    const { ordinal, source_id, source_revision } = member;
    if (!source_id || !source_revision) return;
    if (!note) { onChoose({ordinal, source_id, source_revision}); return; }
    const selected = available.find(doc => doc.document_id === id);
    if (!selected) return;
    const {document_id, version, content_sha256} = selected;
    onChoose({ordinal, source_id, source_revision, document: {document_id, version, content_sha256}});
  }
  return <label>
    {member.relative_path}
    <select aria-label={"链接目标 " + member.relative_path} disabled={disabled || !member.source_id}
      value={value} onChange={event => change(event.currentTarget.value)}>
      <option value="">不映射（保留未解析）</option>
      {older && <option value="previous-version">保留已选的第 {pinned.version} 版</option>}
      {note ? available.map(doc => <option key={doc.document_id} value={doc.document_id}>
        {documentDisplayTitle(doc.title)} · 第 {doc.version} 版
      </option>) : <option value="source">固定原件</option>}
    </select>
  </label>;
}

export function IngestRelationsPanel({selection,document,documents,dirty,canWrite,write,onApplied,onPendingChange,onOpenDocument,onMore,hasMore}:{
 selection:FolderMemberSelection;document:DocumentDto|null;documents:DocumentSummaryDto[];dirty:boolean;canWrite:boolean;
 write:<T>(action:()=>Promise<T>)=>Promise<T>;onApplied:(value:DocumentDto)=>void;onPendingChange:(pending:boolean)=>void;
 onOpenDocument:(id:string)=>void;onMore:()=>void;hasMore:boolean;
}) {
 const [batch,setBatch]=useState<IngestBatchDto|null>(null),[choices,setChoices]=useState<Record<number,ChosenTarget>>({});
 const [query, setQuery] = useState("");
 const [onlyChosen, setOnlyChosen] = useState(false);
 const results = useRef<HTMLDivElement>(null);
 const focusPage = useRef(false);
 const search = useRef<HTMLInputElement>(null);
 const [targetDocs,setTargetDocs]=useState<Record<number,DocumentDto>>({}),[fragmentChoices,setFragmentChoices]=useState<Record<number,string>>({});
 const [attempt,setAttempt]=useState<RelationAttempt|null>(null),[receipt,setReceipt]=useState<IngestRelationsDto|null>(null),[observed,setObserved]=useState<DocumentDto|null>(null),[graph,setGraph]=useState<RelationProjectionDto|null>(null);
 const [busy,setBusy]=useState(false),[message,setMessage]=useState("请读取本批次，再显式选择已保存文档和链接目标。"),[page,setPage]=useState(0);
  const [failure,setFailure]=useState<{origin:unknown}|null>(null);
 const locked=useRef(false),alive=useRef(true),generation=useRef(0);const current=useRef({document,dirty,canWrite});current.current={document,dirty,canWrite};
 const recoveryOwner=useDraftOwner("ingest-relations-input");
 useDraftRecoverySource(recoveryOwner,"原件链接未确认输入",()=>attempt||Object.values(choices).some(Boolean)||Object.values(fragmentChoices).some(Boolean)?[{label:"原件链接未确认输入",text:JSON.stringify({selection,choices,fragmentChoices,...(attempt?{pending_request:attempt}:{})},null,2)}]:[]);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;++generation.current;};},[]);
 const key=JSON.stringify(selection);
  useEffect(()=>{++generation.current;setBatch(null);setChoices({});setQuery("");setOnlyChosen(false);setReceipt(null);setObserved(null);setGraph(null);setFailure(null);setPage(0);setTargetDocs({});setFragmentChoices({});},[key]);
  async function action(work:(epoch:number)=>Promise<void>){if(locked.current)return;locked.current=true;setBusy(true);setFailure(null);const epoch=generation.current;try{await work(epoch);}catch(error){if(alive.current&&epoch===generation.current){setFailure({origin:error});setMessage(failureMessage(error));}}finally{locked.current=false;if(alive.current)setBusy(false);}}
 const valid=(epoch:number)=>alive.current&&epoch===generation.current;
  async function load(){await action(async e=>{const value=await readRelationBatch(coreCommand,selection);if(valid(e)){setBatch(value);setMessage("已读取完整导入批次。这里只整理原件中的链接，不代表当前编辑正文或内容已经审核。");}});}
 async function projection(d:DocumentDto,e:number){const p=await coreCommand<RelationProjectionDto>("document_graph",{document_id:d.document_id,version:d.version});if(p.center.document_id!==d.document_id||p.center.version!==d.version||p.center.content_sha256!==d.content_sha256)throw new Error("关系投影身份不符");if(valid(e))setGraph(p);}
 async function apply(){await action(async e=>{
  if(attempt||!batch||!current.current.document||!current.current.canWrite||current.current.dirty)throw new Error("请先处理草稿、只读状态或未确认请求");
  const base=current.current.document;
  await write(async()=>{
   const fresh=await readRelationBatch(coreCommand,selection);const targets:IngestRelationsApplyInput["targets"]=[];const snapshots:Record<number,DocumentDto>={};
   for(const member of fresh.members){const choice=choices[member.ordinal];if(!choice)continue;
    if(!member.source_id||!member.source_revision)throw new Error("目标原件尚未导入");
    if (choice.source_id !== member.source_id || choice.source_revision !== member.source_revision)
      throw new Error("原件已变化，请重新核对本批次。");
    const target:ChosenTarget={ordinal:member.ordinal,source_id:member.source_id,source_revision:member.source_revision};
    if(markdownMember(member)){
     // A list refresh can advance the same document while a choice is pending.
     // Resolve the exact version selected, including its content identity.
     const summary = choice.document;
     if (!summary || !documents.some(d => d.document_id === summary.document_id &&
       d.source_id === member.source_id && d.source_revision === member.source_revision)) {
       throw new Error("无法核对所选文档，请重新选择。");
     }
     const pinned=await coreCommand<DocumentDto>("document_version",{document_id:summary.document_id,version:summary.version});
     if(pinned.document_id!==summary.document_id||pinned.version!==summary.version||pinned.content_sha256!==summary.content_sha256||pinned.source_id!==member.source_id||pinned.source_revision!==member.source_revision)throw new Error("目标文档版本身份不符");
     target.document={document_id:pinned.document_id,version:pinned.version,content_sha256:pinned.content_sha256};
     snapshots[member.ordinal]=pinned;
    }else if(choice.document)throw new Error("附件选择无效");
    targets.push(target);
   }
   if (targets.length !== Object.keys(choices).length) throw new Error("本批次成员已变化，请重新核对。");
   if(!valid(e)||current.current.document?.document_id!==base.document_id||current.current.document.version!==base.version||current.current.document.content_sha256!==base.content_sha256||current.current.dirty||!current.current.canWrite)throw new Error("准备期间文档或草稿改变；未发送");
   const fragments=selectedFragments(receipt,fragmentChoices,targets,targetDocs);
   const frozen=freezeRelations(selection,fresh,base,targets,current.current.dirty,fragments);setAttempt(frozen);onPendingChange(true);
   // Exactly one write. Errors and lost acknowledgements never rebase or resend.
   const result=await coreCommand<IngestRelationsDto>("ingest_member_relations_apply",{batch_id:selection.batch_id,ordinal:selection.ordinal,body:frozen.body});
   const readback=await coreCommand<DocumentDto>("document_version",{document_id:frozen.body.document_id,version:result.document.version});
   await readRelationBatch(coreCommand,frozen.selection);
   const saved=verifyRelationReceipt(frozen,result,readback);
   if(!valid(e))return;
   setReceipt(result);setTargetDocs(snapshots);setObserved(saved);setAttempt(null);onPendingChange(false);onApplied(saved);
    setMessage(`已保存并核对第 ${saved.version} 版；新增 ${result.added_relations} 条关系，更新 ${result.updated_relations ?? 0} 条正文引用显示设置。未关联项与原始文本仍保留；请逐项核对下方结果。`);
   await projection(saved,e);
  });
 });}
 async function readUnknown(){await action(async e=>{
  if(!attempt)return;
  await readRelationBatch(coreCommand,attempt.selection);
  const d=await coreCommand<DocumentDto>("document_get",{document_id:attempt.body.document_id});
  if(d.document_id!==attempt.body.document_id||d.source_id!==attempt.body.source_id||d.source_revision!==attempt.body.source_revision)throw new Error("读回对象身份不符");
   if(valid(e)){setObserved(d);setMessage(`已只读取得当前保存的第 ${d.version} 版；缺少本次操作的确认记录，处理结果仍待确认。本次请求保留，没有重新发送，也没有改用其他版本重试。`);await projection(d,e);}
 });}
 // Mirror the commit-time rule only for the current source and selected note targets.
 // Attachments can be fixed to their original bytes without a completed OCR job.
 const blocked = batch?.members.find(member =>
   (member.ordinal === selection.ordinal || (choices[member.ordinal] && markdownMember(member)))
   && conversionIncomplete(member));
 const candidates=documents.filter(d=>d.source_id===selection.source_id&&d.source_revision===selection.source_revision);
 const chosen = Object.keys(choices).length;
 const term = query.trim().toLocaleLowerCase();
 const matches = batch?.members.filter(member =>
   (!onlyChosen || choices[member.ordinal]) && member.relative_path.toLocaleLowerCase().includes(term)) ?? [];
 const pages = Math.ceil(matches.length / MEMBERS_PER_PAGE);
 const currentPage = Math.min(page, Math.max(0, pages - 1));
 const first = currentPage * MEMBERS_PER_PAGE;
 function changeFilter(value: string) { setQuery(value); setPage(0); }
 function turnPage(to: number) { focusPage.current = true; setPage(to); }
 useEffect(() => {
   if (!focusPage.current) return;
   focusPage.current = false;
   const area = results.current;
   (area?.querySelector<HTMLSelectElement>("select:enabled") ?? area)?.focus();
 }, [currentPage]);
 function choose(ordinal: number, value?: ChosenTarget) {
   setChoices(old => {
     const next = {...old};
     if (value) next[ordinal] = value;
     else delete next[ordinal];
     return next;
   });
   setFragmentChoices({}); setTargetDocs({}); setReceipt(null);
 }
 return <section aria-label="文件夹原件链接接入" className="relation-mapping">
  <h4>接入原件中的链接与附件</h4>
  <p>从本批次选择笔记和附件。无法确定的链接保留原文，附件仅保存引用。</p>
  <button disabled={busy||!!attempt} onClick={()=>void load()}>读取完整批次映射</button>
  <p>选择这份原件对应的已保存文档。</p>{candidates.map(d=><button key={d.document_id} disabled={busy||dirty||!!attempt} onClick={()=>onOpenDocument(d.document_id)}>{documentDisplayTitle(d.title)} · 第 {d.version} 版</button>)}
  {!candidates.length?<p>已加载文档中没有匹配项；请先从原件创建已保存文档，或继续读取文档页。不会按同名建立关联。</p>:null}
  {hasMore?<button disabled={busy||!!attempt} onClick={onMore}>读取更多已保存文档</button>:null}
  {batch && <>
   <div className="relation-members">
     <strong>{batch.folder_label} · {batch.members.length} 项</strong>
     <p>当前文档 · {documentDisplayTitle(document?.title ?? "未选择")}{document ? " · 第 " + document.version + " 版" : ""}</p>
     {batch.members.length > MEMBERS_PER_PAGE && <>
       <input ref={search} type="search" aria-label="查找批次成员" placeholder="查找文件名或路径"
         value={query} onChange={event => changeFilter(event.currentTarget.value)} onKeyDown={event => {
           if (event.key !== "Escape" || !query || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
           event.stopPropagation(); event.preventDefault(); changeFilter("");
         }}/>
       <div className="relation-filter">
         <button type="button" aria-pressed={onlyChosen} onClick={() => {
           setOnlyChosen(value => !value); setPage(0); setQuery("");
         }}>{onlyChosen ? "查看全部成员" : "只看已选"}</button>
         <span aria-live="polite">{matches.length} 项匹配</span>
       </div>
     </>}
     <div ref={results} tabIndex={-1} className="relation-targets">
       {matches.slice(first, first + MEMBERS_PER_PAGE).map(member =>
         <TargetSelect key={member.ordinal} member={member} documents={documents} choice={choices[member.ordinal]}
           disabled={busy || !!attempt || (chosen >= 200 && !choices[member.ordinal])}
           onChoose={target => choose(member.ordinal, target)}/>)}
       {!matches.length && (term ? <>
         <p>没有匹配的文件。</p>
         <button type="button" onClick={() => { changeFilter(""); search.current?.focus(); }}>清除查找</button>
       </> : <p>{onlyChosen ? "还没有选择目标。" : "本批次没有成员。"}</p>)}
     </div>
     {pages > 1 && <div role="group" aria-label="文件夹成员分页" className="relation-filter">
       <button type="button" disabled={busy || currentPage === 0} onClick={() => turnPage(currentPage - 1)}>上一页成员</button>
       <span>{currentPage + 1} / {pages}</span>
       <button type="button" disabled={busy || currentPage + 1 >= pages} onClick={() => turnPage(currentPage + 1)}>下一页成员</button>
     </div>}
     <p aria-live="polite">本批次已选 {chosen} 项，最多 200 项。{(onlyChosen || term || pages > 1) && "保存时包含其他页和筛选外的选择。"}</p>
   </div>
   {blocked && <p role="status">
     {blocked.relative_path}　{blocked.job_state === "queued" || blocked.job_state === "pending"
       ? "等待转换。前往本批次的资料处理，读取固定批次，再点“开始处理本批文件”。"
       : blocked.job_state === "failed" ? "转换失败。请在文件夹批次里查看原因，重新处理该文件。"
       : "转换尚未完成，请查看这份文件的处理状态。"}
     转换成功后，点“读取完整批次映射”更新状态。
   </p>}
  {receipt?.links.some(l=>l.fragment&&l.target_ordinal!==null&&targetDocs[l.target_ordinal])?<fieldset disabled={busy||!!attempt||dirty||!canWrite}><legend>选择标题或段落</legend><p>核对原文后，选择固定版本中的对应位置。留空的链接继续保持未解析。</p>{receipt.links.filter(l=>l.fragment&&l.target_ordinal!==null&&targetDocs[l.target_ordinal]).map(l=>{const d=targetDocs[l.target_ordinal!];return <label key={l.ordinal}>{l.canvas_node_id ? `节点 ${l.canvas_node_id} · ` : ""}{l.target}#{l.fragment_is_block?"^":""}{l.fragment}<select aria-label={`固定块映射 ${l.ordinal}`} value={fragmentChoices[l.ordinal]??""} onChange={e=>{const value=e.currentTarget.value;setFragmentChoices(old=>({...old,[l.ordinal]:value}));}}><option value="">不映射</option>{d.blocks.map(b=><option key={b.block_id} value={b.block_id}>{documentDisplayTitle(d.title)} · 第 {d.version} 版 · {b.text_projection.slice(0,100)||b.kind}</option>)}</select></label>;})}</fieldset>:null}
   <button disabled={!!blocked||busy||!!attempt||dirty||!canWrite||!document||document.source_id!==selection.source_id||document.source_revision!==selection.source_revision} className="tide-primary" onClick={()=>void apply()}>确认映射并保存原件关系</button></>}
   {attempt?<><p role="alert">处理结果待确认：本次处理记录保留，请先只读核对；不会自动重发，也不会重复建立关系。</p><RawReceiptButton label="未确认关系请求" payload={attempt}/><button disabled={busy} onClick={()=>void readUnknown()}>只读核对原关系请求</button></>:null}
   {receipt?<><RawReceiptButton label="原件链接接入回执" payload={receipt}/><ul aria-label="链接处理结果">{receipt.links.map(l=><li key={l.ordinal}>{l.canvas_node_id ? `节点 ${l.canvas_node_id} · ` : ""}{l.target}：{linkStatusLabel(l.status)}{l.reason?`；${l.syntax==="canvas_file"&&!l.fragment&&l.reason==="fragment_resolution_not_supported"?"此画布节点的子位置暂不支持。":linkReasons[l.reason]??"原因尚未确认，请查看详细记录；不要自行建立关联。"}`:l.status==="unresolved"?"；请核对目标，必要时手动选择。":""}</li>)}</ul></>:null}
  {observed?<RawReceiptButton label="关系文档实际读回" payload={observed}/>:null}
   {graph?<><p>已读取现有关系图：本页 {graph.edges.length} 条关系，仅限当前扫描范围，不代表全库。可在关系空间查看同一固定版本。</p><RawReceiptButton label="现有关系图投影" payload={graph}/></>:null}
   {failure?<RawReceiptButton label="原件链接处理错误详情" payload={diagnosticFailurePayload(failure.origin)}/>:null}
  <p role="status">{message}</p>
 </section>;
}
