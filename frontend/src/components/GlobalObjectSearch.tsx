import { documentDisplayTitle } from "../presentation/documentDisplayTitle";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ApiError } from "../api/client";
import { coreCommand } from "../api/core";
import type { KnowledgeDto, OriginalDto, SearchDto, SemanticCandidateDto, SemanticSearchDto, SemanticSearchInput } from "../api/generated/core-contract";
import type { ObjectReference } from "../api/generated/research-contract";
import { readResourceScope, queryResources } from "../api/personalResources";
import { originalDirectoryPin, originalDirectoryQuery, verifyOriginalDirectoryPage } from "../presentation/originalDirectory";
import { describeKnowledge } from "../spaces/learningKnowledgeBrowse";
import { SearchExcerpt } from "./SearchExcerpt";
import type {ModelConfiguration} from "../api/generated/model-configuration-contract";
import {sameValue} from "../presentation/exchangeProof";
import { coreFailureReason } from "../presentation/labels";

type Result = { key:string;label:string;detail:string;reference?:ObjectReference;sourceId?:string;contentSha?:string };
export function GlobalObjectSearch({query,composing=false,onOpen}:{query:string;composing?:boolean;onOpen:(reference:ObjectReference,contentSha?:string)=>void}) {
  const [results,setResults]=useState<Result[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState("");
  const [namesIncomplete,setNamesIncomplete]=useState(false);
  const [expanded,setExpanded]=useState<string>();
  const [searched,setSearched]=useState(false);
  const [mode,setMode]=useState<"text"|"semantic">("text");
  const [semantic,setSemantic]=useState<SemanticSearchDto>();
  const [localClassifier,setLocalClassifier]=useState(false);
  const [legacySearch,setLegacySearch]=useState(false);
  const epoch=useRef(0),composition=useRef(composing);composition.current=composing;
  useEffect(()=>{epoch.current++;setExpanded(undefined);setResults([]);setError("");setBusy(false);setSearched(false);setSemantic(undefined);},[query]);
  // Starting an IME session is a new editing intent even before the first
  // query change. Invalidate pending reads, but retain already displayed results
  // if composition eventually leaves the query unchanged.
  useLayoutEffect(()=>{if(composing){epoch.current++;setBusy(false);}},[composing]);
  useEffect(()=>()=>{epoch.current++;},[]);
  async function search() {
    if(composition.current)return;
    const value=query.trim(),request=++epoch.current;setMode("text");setExpanded(undefined);setResults([]);setError("");setSearched(false);
    if(!value)return;
    if(new TextEncoder().encode(value).length>512){setError("搜索文字超过本地检索长度限制，请缩短后重试。");return;}
    setBusy(true);
    try {
      const data=await coreCommand<SearchDto>("search",{q:value,active_only:false});
      if(!Array.isArray(data.documents)||!Array.isArray(data.items)||!Array.isArray(data.transforms)
        ||data.document_count!==data.documents.length||data.count!==data.items.length||data.transform_count!==data.transforms.length
        ||[data.documents,data.items,data.transforms].some(rows=>rows.length>20)
        ||data.documents.some(row=>typeof row.document_id!=="string"||!row.document_id||typeof row.title!=="string"||typeof row.head!=="string"||!Number.isSafeInteger(row.version)||row.version<1||!/^[a-f0-9]{64}$/.test(row.content_sha256))
        ||data.items.some(row=>typeof row.knowledge_id!=="string"||!row.knowledge_id||typeof row.head!=="string"||typeof row.status!=="string"||typeof row.active!=="boolean")
        ||data.transforms.some(row=>!Number.isSafeInteger(row.transform_id)||row.transform_id<1||typeof row.source_id!=="string"||!row.source_id||typeof row.head!=="string"||typeof row.engine!=="string"))throw new Error("搜索结果身份或数量不兼容。");
      const rows:Result[]=[
        ...data.documents.map(row=>({key:`document:${row.document_id}`,label:`文档 · ${documentDisplayTitle(row.title)} · v${row.version}`,detail:row.head,contentSha:row.content_sha256,reference:{kind:"document" as const,document_id:row.document_id,version:row.version}})),
        ...data.items.map(row=>({key:`knowledge:${row.knowledge_id}`,label:`知识 · ${row.head}`,detail:describeKnowledge(row),reference:{kind:"knowledge" as const,knowledge_id:row.knowledge_id}})),
        ...data.transforms.map(row=>({key:`transform:${row.transform_id}`,label:`提取文本 · ${row.head}`,detail:"打开对应的原件。提取内容可能无法定位到原文中的精确位置。",sourceId:row.source_id})),
      ];
      if(request!==epoch.current)return;
      // Imported files need no successful extraction before they can be found by name.
      let partial=false;
      try {
        // Use the same permission-scoped, indexed directory as P02/P16.
        // The legacy sources_list response stops at the first 500 records.
        const scope=await readResourceScope();
        if(request!==epoch.current)return;
        const page=verifyOriginalDirectoryPage(await queryResources(scope,originalDirectoryQuery(value,null)),0);
        for(const item of page.items.slice(0,20)){
          const {source_id,sha256}=originalDirectoryPin(item);
          rows.push({key:"source:"+source_id,label:"原件 · "+item.title,detail:"只读原件 · 固定版本 "+sha256.slice(0,10),
            reference:{kind:"source",source_id,sha256}});
        }
      } catch {partial=true;}
      if(request!==epoch.current)return;
      setNamesIncomplete(partial);
      if(new Set(rows.map(row=>row.key)).size!==rows.length)throw new Error("搜索结果包含重复身份。");
      if(request===epoch.current){setResults(rows);setSearched(true);}
    } catch(reason){if(request===epoch.current)setError(coreFailureReason(reason)??"本地内容搜索失败，请重试。");}
    finally{if(request===epoch.current)setBusy(false);}
  }
  async function searchSemantic() {
    if(composition.current)return;
    const q=query.trim(),request=++epoch.current;
    if(!q)return;
    setMode("semantic");setSemantic(undefined);setError("");setBusy(true);
    try {
      // The settings revision is read on explicit search, not cached as a
      // mutable choice on this business page. A read failure cannot fall back.
      const cfg=await coreCommand<ModelConfiguration>("model_configuration_get");
      if(request!==epoch.current)return;
      if(!Number.isSafeInteger(cfg.revision)||cfg.revision<0)throw Error("搜索模型设置无法确认。");
      const legacy=cfg.revision===0;
      setLegacySearch(legacy);
      const body:SemanticSearchInput={q};
      let expected:SemanticSearchDto["model_bindings"];
      if(legacy) {
        if(localClassifier)body.reranker="local-classifier";
      } else {
        if(localClassifier){setLocalClassifier(false);setError("检索设置已更改，请重新搜索以使用已保存模型。");return;}
        if(!/^[a-f0-9]{32}$/.test(cfg.workspace_id)||!/^(initial|[a-f0-9]{32})$/.test(cfg.restore_epoch))throw Error("搜索模型设置无法确认。");
        const selected=(purpose:"embedding"|"rerank")=>{
          const binding=cfg.bindings.find(b=>b.purpose===purpose&&b.lane==="fast");
          if(cfg.routing?.rules.some(rule=>rule.purpose===purpose&&rule.lane==="fast"&&rule.assignment==="disabled"))return null;
          if(!binding)return null;
          const profile=cfg.profiles[binding.profile_id];
          if(!profile)throw Error("搜索模型身份无法确认。");
          return {profile_id:binding.profile_id,model:profile.model};
        };
        expected={embedding:selected("embedding"),rerank:selected("rerank")};
        if(!expected.embedding&&!expected.rerank){setError("快速检索模型未配置或已禁用，请在设置 → 模型与连接中更改，或按文字搜索。");return;}
        body.model_selection={workspace_id:cfg.workspace_id,restore_epoch:cfg.restore_epoch,revision:cfg.revision,lane:"fast"};
      }
      const reply=await coreCommand<SemanticSearchDto>("semantic_search",{body});
      if(request!==epoch.current)return;
      if(body.model_selection && (!sameValue(reply.model_selection,body.model_selection)||!sameValue(reply.model_bindings,expected)))throw Error("检索结果与保存模型不一致。");
      if(request===epoch.current)setSemantic(reply);
    } catch(reason) {
      if(request!==epoch.current)return;
      if(reason instanceof ApiError&&reason.status===503){
        setError("本机语义模型或排序服务暂不可用。仍可按文字搜索。");
      }else if(reason instanceof ApiError&&reason.status===504){
        setError("本地语义查询超过等待时限。仍可按文字搜索。");
      }else{
        setError(coreFailureReason(reason)??"本地语义查询失败，请重试。");
      }
    } finally {
      if(request===epoch.current)setBusy(false);
    }
  }
  async function openSemantic(candidate:SemanticCandidateDto) {
    if(composition.current)return;
    const request=++epoch.current;setError("");setBusy(true);
    try {
      const saved=await coreCommand<KnowledgeDto>("knowledge_get",{id:candidate.knowledge_id});
      if(saved.knowledge_id!==candidate.knowledge_version||saved.body!==candidate.body
        ||saved.anchor_id!==candidate.anchor_id||saved.source_id!==candidate.source_id){
        throw new Error("语义结果与固定知识身份不一致。");
      }
      if(request===epoch.current&&!composition.current)onOpen({kind:"knowledge",knowledge_id:candidate.knowledge_version});
    } catch(reason){
      if(request===epoch.current)setError(coreFailureReason(reason)??"固定知识未能读回，请刷新语义结果。");
    } finally {
      if(request===epoch.current)setBusy(false);
    }
  }
  async function open(row:Result) {
    if(composition.current)return;
    const request=++epoch.current;setError("");setBusy(true);
    try {
      let reference=row.reference;
      if(!reference) {
        const original=await coreCommand<OriginalDto>("source_original",{source_id:row.sourceId});
        if(original.source_id!==row.sourceId||!/^[a-f0-9]{64}$/.test(original.sha256))throw new Error("原件身份不匹配。");
        reference={kind:"source",source_id:original.source_id,sha256:original.sha256};
      }
      if(request===epoch.current&&!composition.current)onOpen(reference,row.contentSha);
    } catch(reason){if(request===epoch.current)setError(coreFailureReason(reason)??"对象打开未完成，请重试。");}
    finally{if(request===epoch.current)setBusy(false);}
  }
  const prepared=semantic?new Map(semantic.candidates.map(candidate=>[candidate.knowledge_id,candidate])):undefined;
  const useReranker=Boolean(semantic&&(semantic.reranker.complete
    || !semantic.embedding.complete&&semantic.reranker.rank.length>0));
  const rank=semantic?(useReranker?semantic.reranker.rank:semantic.embedding.rank):[];
  return <section aria-label="全局本地对象搜索">
    <div className="command-local-options"><button type="button" data-search-local disabled={busy||composing||!query.trim()} onClick={()=>void search()}>搜索本地内容</button>
    <button type="button" disabled={busy||composing||!query.trim()} onClick={()=>void searchSemantic()}>语义搜索已接受知识</button>
    {legacySearch&&<label><input type="checkbox" disabled={busy} checked={localClassifier}
      onChange={event=>setLocalClassifier(event.currentTarget.checked)}/>使用本机分类重排（旧版未配置）</label>}</div>
    <p>按原件、文档、知识与提取文本查找，每类最多显示 20 项。语义搜索只排序已接受的知识。</p>
    {busy?<p role="status">{mode==="semantic"?"正在读取本地语义结果…":"正在读取本地对象…"}</p>:null}
    {error?<p role="alert">{error}</p>:null}
    {mode==="text"?<>
      {searched&&namesIncomplete?<p role="status">文件名检索不完整，其他结果仍可查看。</p>:null}
      {searched && (!namesIncomplete || results.length>0)?<p role="status">{results.length} 个对象结果{results.length>=20?"，可缩小查找范围":""}。</p>:null}
      {results.length>0 && <ul className="command-local-results" aria-label="全局本地对象结果">{results.map(row=><li key={row.key}>
        <button type="button" data-object-result disabled={busy||composing} onClick={()=>void open(row)}>{row.label}</button>
        <SearchExcerpt text={row.detail} term={query.trim()} title={row.label} expanded={expanded===row.key}
          toggle={()=>setExpanded(v=>v===row.key?undefined:row.key)}/>
      </li>)}</ul>}
    </>:semantic?<>
      {semantic.status==="EMPTY"?<p role="status">工作区暂无已接受的知识。可以按文字搜索资料。</p>:null}
      {semantic.status==="UNAVAILABLE"?<p role="status">本机语义模型或排序服务暂不可用。仍可按文字搜索。</p>:null}
      {semantic.status!=="EMPTY"&&semantic.reranker.protocol&&!semantic.reranker.complete
        ?<p role="status">本机分类重排暂不可用。</p>:null}
      {rank.length>0?<><p role="status">{semantic.status==="PARTIAL"?"语义查询部分可用。":""}{useReranker?"按重排结果显示":"按向量相似度显示"} {rank.length} / {semantic.candidate_count} 条知识。</p>
        <ol className="command-local-results" aria-label="本地语义搜索结果">{rank.flatMap(row=>{
          const candidate=prepared?.get(row.knowledge_id);
          if(!candidate)return [];
          const text=candidate.body.replace(/\s+/g," ").trim();
          return <li key={row.knowledge_id}><button type="button" data-object-result disabled={busy||composing} onClick={()=>void openSemantic(candidate)}>{text.slice(0,140)}{text.length>140?"…":""}</button></li>;
        })}</ol></>:null}
    </>:null}
  </section>;
}
