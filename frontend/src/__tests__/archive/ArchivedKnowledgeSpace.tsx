// Historical standalone search with a local reader. Production uses the embedded ledger.
import {Section} from "../../components/RealData";
import {CanonicalLibrarySpace} from "../../spaces/CanonicalLibrarySpace";
import {useKnowledgeWorkspace} from "../../spaces/CanonicalKnowledgeSpace";

export function ArchivedKnowledgeSpace(props:Parameters<typeof useKnowledgeWorkspace>[0]) {
  const {searchForm,results,reviewPanel,ledgerMode,setLedgerMode,documentId,selectDocument,draftDirty}=useKnowledgeWorkspace(props);
  return <Section title="知识库">
    {searchForm}
    <button type="button" aria-expanded={ledgerMode === "visible"}
      onClick={() => setLedgerMode(mode => mode === "visible" ? "hidden" : "visible")}>
      {ledgerMode === "visible" ? "查看搜索结果" : "浏览知识账本"}
    </button>
    {results}
    {documentId?<div><button onClick={()=>void selectDocument(null)}>关闭搜索文档</button><CanonicalLibrarySpace key={documentId} purpose="reader" initialDocumentId={documentId} onDirtyChange={value=>{draftDirty.current=value;}}/></div>:null}
    {reviewPanel}
  </Section>;
}
