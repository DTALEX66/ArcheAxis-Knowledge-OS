import { OpticalLayer } from "../design-system/OpticalLayer";
import { GlassSurface } from "../design-system/GlassSurface";
import { AaosIcon } from "./AaosIcon";
import { documentDisplayTitle } from "../presentation/documentDisplayTitle";
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { coreCommand } from "../api/core";
import type { DocumentSearchDto, SearchDto } from "../api/generated/core-contract";
import { coreFailureReason } from "../presentation/labels";

/** Display only the excerpt actually returned by Core. Measure wrapping rather
 * than guessing the length of Chinese, Latin and mixed-script lines. */
function SearchExcerpt({text, term, title, expanded, toggle}:{
  text:string; term:string; title:string; expanded:boolean; toggle:()=>void;
}) {
  const id=useId();
  const line=useRef<HTMLParagraphElement>(null);
  const [clipped,setClipped]=useState(false);
  useLayoutEffect(()=>{
    const el=line.current;
    if (!el || expanded) return;
    const check=()=>setClipped(el.scrollHeight>el.clientHeight+1);
    check();
    if (typeof ResizeObserver==="undefined") return;
    const observer=new ResizeObserver(check);
    observer.observe(el);
    return ()=>observer.disconnect();
  },[expanded,text]);
  const start=term ? text.indexOf(term) : -1;
  return <div className="home-excerpt">
    <p id={id} ref={line} data-expanded={expanded}>{start<0 ? text :
      <>{text.slice(0,start)}<mark>{term}</mark>{text.slice(start+term.length)}</>}</p>
    {(clipped || expanded) && <button type="button" aria-expanded={expanded} aria-controls={id}
      aria-label={(expanded ? "收起摘要 · " : "展开摘要 · ")+title} onClick={toggle}>
      {expanded ? "收起摘要" : "展开摘要"}
    </button>}
  </div>;
}

/** Explicit local Core text search, independent of AI/provider availability. */
export function LocalDocumentSearch({ onOpenDocument, onOpenResult, onImport }: {
  onImport?: () => void;
  onOpenDocument?: (id: string) => void;
  onOpenResult?: (result: DocumentSearchDto) => void;
}) {
  const resultsId=useId();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<DocumentSearchDto[]>([]);
  const [searchedQuery, setSearchedQuery] = useState<string | null>(null);
  const [expanded,setExpanded]=useState<string>();
  const list=useRef<HTMLUListElement>(null);
  function moveResult(event:KeyboardEvent<HTMLElement>, index?:number) {
    if (!onImport || !results.length || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey
      || event.nativeEvent.isComposing || event.nativeEvent.keyCode===229 || composing.current) return;
    if (event.key!=="ArrowDown" && event.key!=="ArrowUp") return;
    const down=event.key==="ArrowDown";
    const next=index===undefined ? (down ? 0 : results.length-1) : index+(down ? 1 : -1);
    const button=list.current?.querySelectorAll<HTMLButtonElement>("li > button")[next];
    if (button?.disabled) return;
    event.preventDefault();
    (button ?? field.current)?.focus();
  }
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const [canRetry, setCanRetry] = useState(false);
  const epoch = useRef(0);
  const field = useRef<HTMLInputElement>(null);
  const composing = useRef(false);
  useEffect(() => () => { epoch.current++; }, []);
  async function search() {
    if (busy || composing.current) return;
    setExpanded(undefined);
    const value = query.trim();
    const request = ++epoch.current;
    setFailure(""); setCanRetry(false); setResults([]); setSearchedQuery(null);
    if (!value) { setBusy(false); return; }
    if (new TextEncoder().encode(value).length > 512) {
      setBusy(false); setFailure("搜索文字超过本地检索长度限制，请缩短后重试。"); return;
    }
    setBusy(true);
    try {
      const result = await coreCommand<SearchDto>("search", { q: value, active_only: false });
      const rows = result.documents;
      if (!Array.isArray(rows) || rows.length > 20 || result.document_count !== rows.length
          || new Set(rows.map(row => row.document_id)).size !== rows.length
          || rows.some(row => typeof row.document_id !== "string" || !row.document_id
            || typeof row.title !== "string" || typeof row.head !== "string"
            || !Number.isSafeInteger(row.version) || row.version < 1
            || typeof row.content_sha256 !== "string" || !/^[a-f0-9]{64}$/.test(row.content_sha256))) {
        throw new Error("本地文档搜索结果身份或数量不兼容。");
      }
      if (request === epoch.current) { setResults(rows); setSearchedQuery(value); }
    } catch (error) {
      if (request === epoch.current) {
        setCanRetry(true);
        setFailure(onImport ? "本地搜索暂不可用。" : coreFailureReason(error) ?? "本地文档搜索未完成，请重试。");
      }
    } finally { if (request === epoch.current) setBusy(false); }
  }
  function changeQuery(value:string) {
    epoch.current++;
    setExpanded(undefined);
    setQuery(value); setBusy(false); setResults([]); setSearchedQuery(null); setFailure("");
  }
  const resultsOpen=busy || Boolean(failure) || searchedQuery !== null;
  function clearHomeSearch(){changeQuery("");field.current?.focus();}
  const input = <input ref={field} type="search" value={query}
    aria-label={onImport ? "搜索本地知识与资料" : undefined}
    aria-controls={onImport && resultsOpen ? resultsId : undefined}
    placeholder={onImport ? "搜索本地知识与资料" : undefined}
    onCompositionStart={() => { composing.current = true; }} onCompositionEnd={() => { composing.current = false; }}
    onKeyDown={event => {
      if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229 || composing.current) {
        if (event.key === "Enter") event.preventDefault();
        return;
      }
      moveResult(event);
      if (onImport && event.key==="Escape" && expanded) {
        event.preventDefault(); event.stopPropagation(); setExpanded(undefined); return;
      }
      if (onImport && event.key==="Escape" && query) {
        event.preventDefault(); event.stopPropagation(); clearHomeSearch();
      }
    }}
    onChange={event => changeQuery(event.target.value)} />;
  const matches = <>
    {busy ? <p role="status">正在搜索本地文档…</p> : null}
    {failure ? <p role="alert">{failure}{onImport && canRetry && <button type="button" onClick={()=>void search()}>重试</button>}</p> : null}
    {searchedQuery !== null ? <p role="status">“{searchedQuery}” · {results.length} 个文档结果{results.length === 20 ? "（达到本次上限，可缩小搜索范围）" : onImport && !results.length ? "。试试文档标题或正文中的其他词。" : ""}</p> : null}
    {results.length > 0 && <ul ref={list} aria-label="本地文档搜索结果" tabIndex={onImport ? 0 : undefined}>{results.map((row,index) => <li key={row.document_id}>
      <button onKeyDown={event=>moveResult(event,index)} disabled={!onOpenResult && !onOpenDocument} onClick={() => onOpenResult ? onOpenResult(row) : onOpenDocument?.(row.document_id)}>{documentDisplayTitle(row.title)} · 第 {row.version} 版</button>
      {onImport ? <SearchExcerpt text={row.head} title={documentDisplayTitle(row.title)}
        term={searchedQuery ?? ""} expanded={expanded===row.document_id}
        toggle={()=>setExpanded(previous=>previous===row.document_id ? undefined : row.document_id)}/>
        : <p>{row.head}</p>}<small>{row.source_id ? "关联原件" : "独立文档"}</small>
    </li>)}</ul>}
  </>;
  if (onImport) return <>
    <form role="search" aria-label="本地文档搜索" className="home-search-bar"
      onSubmit={event=>{event.preventDefault(); void search();}}>
      <OpticalLayer role="segments"/>
      <button type="submit" aria-label="搜索文档" title="搜索文档" disabled={busy}>
        <AaosIcon name="Search" size={22}/>
      </button>
      {input}
      <span aria-hidden="true" className="home-search-divider"/>
      <button type="button" className="home-import" onClick={onImport}>
        <AaosIcon name="ImportDocument" size={20}/>导入资料
      </button>
    </form>
    {resultsOpen && <GlassSurface as="section" id={resultsId} material="floating" lens={false}
      className="home-search-results" aria-label="本地搜索结果" onKeyDown={event=>{
        if(event.key==="Escape"&&!event.nativeEvent.isComposing && event.nativeEvent.keyCode!==229){
          event.preventDefault(); event.stopPropagation();
          if (expanded) {
            setExpanded(undefined);
            if ((event.target as HTMLElement).closest(".home-excerpt")) {
              (event.target as HTMLElement).closest("li")?.querySelector<HTMLButtonElement>(":scope > button")?.focus();
            }
          } else clearHomeSearch();
        }
      }}>
      <button type="button" onClick={clearHomeSearch}>清除搜索</button>
      {matches}
    </GlassSurface>}
  </>;
  return <section className="ui-local-search" aria-label="本地文档搜索">
    <h2>查找已保存文档</h2>
    <p>搜索本地文档标题与正文，最多显示 20 个结果。AI 语义检索另行进入。</p>
    <form onSubmit={event => { event.preventDefault(); void search(); }}>
      <label>搜索本地文档{input}</label>
      <button disabled={busy || !query.trim()} title={!query.trim()?"请先输入关键词":busy?"搜索进行中":undefined}>搜索文档</button>
    </form>
    {matches}
  </section>;
}
