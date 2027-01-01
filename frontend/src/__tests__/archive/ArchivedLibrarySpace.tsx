// Historical rendering fixture. Never imported by the application.
import {useState,type CSSProperties} from "react";
import {useLibraryWorkspace} from "../../spaces/CanonicalLibrarySpace";
import { documentDisplayTitle } from "../../presentation/documentDisplayTitle";
import { RawReceiptButton } from "../../components/DiagnosticConsole";
import { DocumentEmbeds } from "../../components/DocumentEmbeds";
import { Section } from "../../components/RealData";
import { JobContent } from "../../components/JobContent";
import { CheckPanel } from "../../components/CheckPanel";
import { BackupPanel } from "../../components/BackupPanel";
import { ContainerMemberChain } from "../../components/ContainerMemberChain";
import { ContentDetectionPanel } from "../../components/ContentDetectionPanel";
import { TemplateLauncher } from "../../templates/TemplateWorkspace";
import { XiaoqiPanel } from "../../components/XiaoqiPanel";
import "../../components/xiaoqi-trigger.css";

export function ArchivedLibrarySpace(props:Parameters<typeof useLibraryWorkspace>[0]) {
  const {purpose}=props;
  const [xiaoqiOpen,setXiaoqiOpen]=useState(false);
  const result=useLibraryWorkspace(props);
  if(!("model" in result))return result;
  const {
    listControls,openDocument,onOpenCapability,dirtyDocumentIds,publishDirtyState,
    importing,importFile,importReceipt,folderRelations,sourceNavigation,sources,sourcePage,
    setSourcePage,source,open,original,bytes,sourceAuxiliaryStatus,sourcePreview,subtitleExcerpt,
    originalTextCitation,folderJob,epubSeek,setEpubSeek,onKnowledge,seekSourceMedia,setAnchors,
    mediaDuration,anchorNavigation,sourceAnchorLinks,document,busy,auxiliary,singleWrite,create,
    openedDocuments,closeDocumentTab,noteUncertain,createOriginal,documentNavigation,documents,
    nextDocumentCursor,loadingDocuments,loadMoreDocuments,navigation,versionNavigation,originalPane,
    documentEditor,revisionBasis,onOpenReference,savedCollection,savedCanvas,versionControls,
    exportDocument,canvasExportAction,exportProof,message,failure,importFailure,failureReason,
    dirty,closeTabConfirm
  }=result.model;
  return <Section title="资料库">
    {listControls}
    <TemplateLauncher onOpen={id=>void openDocument(id)} onOpenCapability={onOpenCapability} onDirtyChange={value=>{if(value)dirtyDocumentIds.current.add("template-properties");else dirtyDocumentIds.current.delete("template-properties");publishDirtyState();}} />
    <p className="muted">原件保留其不可变版本；草稿自动保存到本地核心，引用绑定原件版本。</p>
    <label className="content-import" data-section="import" tabIndex={-1}>导入原件 <input type="file" aria-label="导入原件" disabled={importing} onChange={(event) => { const file = event.target.files?.[0]; if (file) void importFile(file); event.target.value = ""; }} /></label>
    {importReceipt?<dl className="receipt-grid" aria-label="导入结果"><div><dt>来源文件</dt><dd>{importReceipt.name}</dd></div><div><dt>原件大小</dt><dd>{importReceipt.bytes} 字节</dd></div><div><dt>导入状态</dt><dd>{importReceipt.state}</dd></div><div><dt>下一步</dt><dd>选择原件阅读或执行转换，再从实际引文整理待审核知识。</dd></div></dl>:null}
    {folderRelations}
    <div className="canonical-library">
      <nav ref={sourceNavigation} tabIndex={-1} className="canonical-sources" data-section="sources" aria-label="保留原件">
        {sources.length === 0 ? <p>暂无原件。</p> : sources.slice(sourcePage*30,(sourcePage+1)*30).map((item) => <button type="button" key={item.source_id} aria-current={source?.source_id === item.source_id ? "true" : undefined} onClick={() => void open(item)}>{item.original_name}</button>)}
        {sources.length>30?<div><button disabled={sourcePage===0} onClick={()=>setSourcePage(value=>value-1)}>上一组原件</button><span>{sourcePage+1} / {Math.ceil(sources.length/30)}</span><button disabled={(sourcePage+1)*30>=sources.length} onClick={()=>setSourcePage(value=>value+1)}>下一组原件</button></div>:null}
      </nav>
      {source && original && bytes ? <div className="canonical-content">
        <h4>{source.original_name}</h4>
        {sourceAuxiliaryStatus}
        <div className="canonical-reading">
          <div>
          {sourcePreview}
          {subtitleExcerpt}
          {originalTextCitation}
          <JobContent key={`job:${source.source_id}`} pinnedJobId={folderJob?.source_id===source.source_id?folderJob.job_id:undefined} sourceId={source.source_id} name={source.original_name} sourceRevision={source.source_revision} epubSeek={epubSeek?.sourceId===source.source_id?epubSeek.position:undefined} onEpubSeek={position=>setEpubSeek({sourceId:source.source_id,position})} onKnowledge={onKnowledge} onTimeSeek={seconds=>seekSourceMedia(source.source_id,seconds)} onAnchor={anchor=>setAnchors(previous=>previous.some(item=>item.anchor_id===anchor.anchor_id)?previous:[...previous,anchor])} mediaDurationSeconds={mediaDuration?.sourceId===source.source_id?mediaDuration.seconds:undefined}/>
          <ContainerMemberChain key={`members:${source.source_id}`} sourceId={source.source_id} />
          {original && original.media_type === "application/octet-stream" ? <ContentDetectionPanel key={`detect:${source.source_id}`} sourceId={source.source_id} name={source.original_name} /> : null}
          </div>
          <aside ref={anchorNavigation} tabIndex={-1} data-section="anchors" aria-label="来源版本证据">
            <h4>来源与引用</h4>
            <p>引用绑定不可变原件版本，选择引用可回到已记录位置。</p>
            <p>原件内容与保存记录一致。</p><RawReceiptButton label="原件与来源详细信息" category="data" payload={{source_id:source.source_id,source_revision:source.source_revision,sha256:original.sha256}}/>
            {sourceAnchorLinks}
          </aside>
        </div>
        {!document ? <button type="button" disabled={busy||!!auxiliary?.linkedDocumentUnavailable} onClick={() => void singleWrite(create)}>创建可编辑草稿</button> : null}
      </div> : <p className="muted">选择一个原件开始阅读。</p>}
    </div>
    {openedDocuments.length > 0 ? <nav className="document-tab-strip" role="tablist" aria-label="已打开文档标签">
      {openedDocuments.map(item => <div className="document-tab" key={item.document_id}>
        <button type="button" role="tab" aria-selected={document?.document_id === item.document_id} onClick={() => void openDocument(item.document_id)}>
          {documentDisplayTitle(item.title)}<small>v{item.version}{dirtyDocumentIds.current.has(item.document_id) ? " · 未保存" : ""}</small>
        </button>
        <button type="button" aria-label={`关闭文档标签 ${documentDisplayTitle(item.title)}`} disabled={busy} onClick={() => void closeDocumentTab(item.document_id)}>×</button>
      </div>)}
    </nav> : null}
    <button type="button" disabled={busy||noteUncertain} onClick={() => void singleWrite(createOriginal)}>新建原创笔记</button>
    {noteUncertain?<div aria-label="待确认的笔记创建"><p>笔记创建结果尚未确认，原请求保留。</p><button disabled={busy} onClick={()=>void singleWrite(createOriginal)}>重试同一次笔记创建</button><button disabled={busy} onClick={()=>void singleWrite(()=>createOriginal(true))}>检查笔记创建结果</button></div>:null}
    <nav ref={documentNavigation} tabIndex={-1} data-section="documents" aria-label="已保存文档">{documents.map(item => <button type="button" key={item.document_id} onClick={() => void openDocument(item.document_id)}>{documentDisplayTitle(item.title)} · 文档</button>)}</nav>
    {nextDocumentCursor ? <button type="button" disabled={loadingDocuments} onClick={() => void loadMoreDocuments()}>{loadingDocuments ? "正在加载文档…" : "加载更多文档"}</button> : null}
    {!source && navigation?.section === "anchors" ? <section ref={anchorNavigation} tabIndex={-1} data-section="anchors" aria-label="来源版本证据"><p>请先选择实际来源原件；未关联原件的文档可以没有来源锚点。</p></section> : null}
    {!document && navigation?.section === "versions" ? <div ref={versionNavigation} tabIndex={-1} data-section="versions" aria-label="文档版本导航"><p>请先选择已保存文档，再查看它的历史版本。</p></div> : null}
        {document ? <>
          {document.source_id ? <section className="original-derived-split" aria-label="原件与派生文档并排阅读" style={{"--derived-focus":1} as CSSProperties}>
            {originalPane}
            <article className="original-derived-pane" aria-label="派生文档与版本核验">
              <header><h4>派生文档</h4><p>文档第 {document.version} 版</p><RawReceiptButton label="文档内容详细信息" category="data" payload={{document_id:document.document_id,version:document.version,content_sha256:document.content_sha256}}/></header>
               {documentEditor}
              <CheckPanel key={`checks:${document.document_id}:${document.version}`} document={document} onRevisionBasis={value=>{revisionBasis.current=value;}} />
            </article>
          </section> : <>
           {documentEditor}
          <CheckPanel key={`checks:${document.document_id}:${document.version}`} document={document} onRevisionBasis={value=>{revisionBasis.current=value;}} />
          </>}
          <DocumentEmbeds key={`${document.document_id}:${document.version}:${document.content_sha256}`} editor={document.editor_json} onOpenReference={onOpenReference}/>{savedCollection(document)}{savedCanvas}
          {versionControls}
          <div className="space-section-region" data-section="export" tabIndex={-1} aria-label="文档导出"><button type="button" disabled={busy} onClick={()=>void singleWrite(()=>exportDocument("markdown"))}>Markdown 导出到产品资料目录</button><button type="button" disabled={busy} onClick={()=>void singleWrite(()=>exportDocument("obsidian"))}>Obsidian 包导出到产品资料目录</button>{canvasExportAction}</div>
          {exportProof?<RawReceiptButton label="导出详情与内容损失" payload={exportProof} />:null}
        </> : null}
    {message ? <p role={failure ? "alert" : "status"}>{message}</p> : null}{failure&&importFailure?.summary===message?<RawReceiptButton label="原件导入错误详细信息" category="data" payload={importFailure.detail}/>:null}
    {failureReason ? <p className="state-reason">{failureReason}</p> : null}
    <BackupPanel hasUnsavedDrafts={dirty.current} />
    {purpose === "reader" && (
      <>
        <button
          className="xiaoqi-trigger-btn"
          onClick={() => setXiaoqiOpen(true)}
          aria-label="打开知知助手"
        >
          💬
        </button>
        <XiaoqiPanel
          isOpen={xiaoqiOpen}
          onClose={() => setXiaoqiOpen(false)}
          currentContext={document?.title ? documentDisplayTitle(document.title) : source?.original_name}
        />
      </>
    )}
    {closeTabConfirm.dialog}
  </Section>;
}
