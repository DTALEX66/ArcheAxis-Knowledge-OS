import { useLayoutEffect, useRef, useState } from "react";
import { ApiError } from "../api/client";
import { coreCommand } from "../api/core";
import type { DocumentDto, SourceDto } from "../api/generated/core-contract";
import { useOptionalCoreWorkingState } from "../presentation/useCoreWorkingState";
import { issueKey, readReview, recordReview, reviewSubtitleLabel, sourceExcerpts, type Action, type Pin, type Review, type ReviewScope } from "../presentation/materialReview";
import { OriginalTextCitation } from "./OriginalTextCitation";
import "./MaterialReview.css";

type Props = { document: DocumentDto; disabled: boolean };
const labels = {
  pending:"待复核", checked:"已人工核对", confirmed:"已确认保留", revised:"已记修订意见",
  unreviewed:"未登记", needs_review:"需要重新核对",
};

function Excerpt({label, source, pin, onChange}: {
  label:string; source:Pick<Pin,"source_id"|"source_revision">; pin:Pin|null; onChange:(pin:Pin|null)=>void;
}) {
  const [data,setData] = useState<Awaited<ReturnType<typeof sourceExcerpts>>|null>(null);
  const [error,setError] = useState("");
  const [refresh,setRefresh] = useState(0);
  useLayoutEffect(()=>{
    let current = true;
    setData(null);
    setError("");
    void sourceExcerpts(source.source_id,source.source_revision).then(value=>{
      if (current) setData(value);
    },()=>{if(current) setError("不能核对这份原件，请重新打开。");});
    return ()=>{current=false;};
  },[source.source_id,source.source_revision,refresh]);
  if(!data) return <p role="status">{error || "正在核对原件…"}</p>;
  return <>
    <label>{label}引文
      <select value={pin?.anchor_id ?? ""} onChange={e=>onChange(data.excerpts.find(row=>row.anchor_id===e.target.value) ?? null)}>
        <option value="">请选择已定位的文字</option>
        {data.excerpts.map((p,i)=><option key={p.anchor_id} value={p.anchor_id}>{data.labels.get(p.anchor_id) ?? i+1} · {p.quote.slice(0,90)}</option>)}
      </select>
    </label>
    {data.unavailable>0 && <p role="status">有 {data.unavailable} 条引文无法核对，请回到原件检查位置和处理结果。</p>}
    <details><summary>从这份原件新增引文</summary>
      <OriginalTextCitation sourceId={source.source_id} revision={source.source_revision} bytes={data.bytes}
        onAnchor={()=>{onChange(null);setRefresh(n=>n+1);}}/>
    </details>
    {pin && <><blockquote>{pin.quote}</blockquote>
      <label>{label}原始出版域名 <input value={pin.origin} placeholder="例如 lab.example"
        onChange={e=>onChange({...pin,origin:e.target.value.trim().toLowerCase()})}/></label>
    </>}
  </>;
}

function Evidence({index, sources, pin, onChange}:{
  index:number; sources:SourceDto[]; pin:Pin|null; onChange:(pin:Pin|null)=>void;
}) {
  const [id,setId]=useState(pin?.source_id ?? "");
  const source=sources.find(row=>row.source_id===id);
  const label="证据 "+(index+1);
  return <fieldset><legend>{label}</legend>
    <label>{label}资料 <select value={id} onChange={e=>{setId(e.target.value);onChange(null);}}>
      <option value="">选择固定原件</option>
      {sources.map(row=><option key={row.source_id} value={row.source_id}>{row.original_name} · {row.sha256.slice(0,10)}</option>)}
    </select></label>
    {source && <Excerpt key={source.source_id} label={label} source={source} pin={pin} onChange={onChange}/>}
    {!source && pin && <p>{pin.origin} · {pin.quote}</p>}
  </fieldset>;
}

function ReviewEditor({document:doc,disabled,scope}: Props & {scope:ReviewScope}) {
  const [name,setName] = useState("");
  const [issue,setIssue] = useState("");
  const [review,setReview] = useState<Review|null>(null);
  const [sources,setSources] = useState<SourceDto[]>([]);
  const [target,setTarget] = useState<Pin|null>(null);
  const [subject,setSubject] = useState("");
  const [unit,setUnit] = useState("");
  const [evidence,setEvidence] = useState<(Pin|null)[]>([]);
  const [note,setNote] = useState("");
  const [message,setMessage] = useState("");
  const [busy,setBusy] = useState(false);
  const mounted=useRef(false), lock=useRef(false);
  useLayoutEffect(()=>{mounted.current=true;return ()=>{mounted.current=false;};},[]);
  function show(value:Review) {
    const d=value.record?.decision;
    setReview(value);setTarget(d?.target ?? null);setSubject(d?.subject ?? "");setUnit(d?.unit ?? "");
    setEvidence(d?.evidence ?? []);setNote(d?.note ?? "");
  }
  async function run(action:()=>Promise<void>) {
    if(lock.current) return;
    lock.current=true; setBusy(true); setMessage("");
    try{await action();}
    catch {if(mounted.current){setReview(null);setMessage("未能核实本版记录。请重新读取，不会自动提交。");}}
    finally {lock.current=false;if(mounted.current)setBusy(false);}
  }
  async function load() {
    setReview(null);
    const key=await issueKey(name);
    const [value,list] = await Promise.all([readReview(doc,scope,key),coreCommand<{sources:SourceDto[]}>("sources_list")]);
    if(!mounted.current)return;
    setSources(list.sources.filter(s=>s.source_id!==doc.source_id && s.sha256===s.source_revision));
    setIssue(key);show(value);
  }
  const pins=evidence.filter((p):p is Pin=>!!p);
  const incomplete=pins.length!==evidence.length || pins.some(p=>!p.origin);
  async function write(action:Action) {
    if (!review || !target || disabled) return;
    try {
      const saved = await recordReview(doc,{...scope,document_id:doc.document_id,version:doc.version,content_sha256:doc.content_sha256,
        issue_id:issue,expected_revision:review.revision,subject,unit,target,evidence:pins,action,note});
      if(!mounted.current)return;
      show(saved);setMessage("已保存并读回本版决定。");
    } catch(e) {
      if(!mounted.current)return;
      if(e instanceof ApiError && e.status===409) {
        const current=await readReview(doc,scope,issue);
        if(!mounted.current)return;
        show(current);setMessage("记录已改变，已读取最新决定，请重新核对。");
      } else if(e instanceof ApiError && e.status===422) {
        setMessage("未通过校验。请核对引文、主题、单位和独立出处。");
      } else {
        setReview(null);
        setMessage("保存结果未知，请重新读取此疑点。不会自动重发。");
      }
    }
  }
  const d=review?.record?.decision;
  const subtitle = review?.locations[0] && reviewSubtitleLabel(review.locations[0].position);
  const checked=review?.status==="checked";
  const editing=review?.status==="pending" || review?.status==="needs_review";
  return <details className="material-review" data-context-surface="material-review" data-context-identity={JSON.stringify([scope.restore_epoch,doc.document_id,doc.version,doc.content_sha256,issue,review?.revision,target?.anchor_id,...pins.map(pin=>pin.anchor_id)])}><summary data-context-command="inspect" data-context-label="展开或收起校对">校对这份资料 · 第 {doc.version} 版</summary>
    <fieldset disabled={busy}>
      <label>疑点名称 <input maxLength={120} value={name} placeholder="例如 泵压" onChange={e=>{
        setName(e.target.value);setReview(null);setMessage("");
      }}/></label>
      <button type="button" data-context-command="inspect" data-context-reason="请先输入疑点名称" disabled={!name.trim()} onClick={()=>void run(load)}>读取或登记疑点</button>
      {review && <fieldset disabled={disabled} key={issue+":"+review.revision}>
        <legend>{labels[review.status]}</legend>
        {!d ? <>
          <Excerpt label="待核原文" source={{source_id:doc.source_id!,source_revision:doc.source_revision!}} pin={target} onChange={setTarget}/>
          <div className="review-quantity">
          <label>共同主题 <input placeholder="引文中的原词" value={subject} onChange={e=>setSubject(e.target.value)}/></label>
          <label>单位（可选）<input value={unit} onChange={e=>setUnit(e.target.value)}/></label>
          </div>
          <button className="review-submit" type="button" disabled={!target?.origin || subject.trim().length<2} onClick={()=>void run(()=>write("pending"))}>登记待复核</button>
        </> : <>
          <p>{d.subject} · {d.unit} · {d.target.origin}</p>
          {subtitle && <p>{subtitle}</p>}
          <blockquote data-context-copy="复制待核原文">{d.target.quote}</blockquote>
          {editing ? <>
            <p>从两家独立来源选取含相同主题和单位的引文。每份原件须保留原始 https 地址。</p>
            {!!evidence.length && <div className="review-sources">
              {evidence.map((p,i)=><Evidence key={i} index={i} sources={sources} pin={p} onChange={next=>setEvidence(prev=>prev.map((v,j)=>i===j ? next:v))}/>)}
            </div>}
            {evidence.length<8 && <button type="button" data-context-command="edit" onClick={()=>setEvidence(prev=>[...prev,null])}>添加证据</button>}
            {!!evidence.length && <button type="button" onClick={()=>setEvidence(prev=>prev.slice(0,-1))}>移除最后一份</button>}
            <button className="review-submit" type="button" data-context-command="verify" data-context-reason="请选择完整证据并核对编辑权限" data-context-confirm="记录你已经核对所选的固定证据。此操作不会替你判断证据是否独立。" disabled={incomplete||!pins.length} onClick={()=>void run(()=>write("checked"))}>我已核对这些证据</button>
          </> : d.evidence.map((p,i)=><p key={p.anchor_id}>证据 {i+1} · {p.origin} · {p.quote}</p>)}
          {checked && pins.length>=2 && <>
            <button className="review-submit" type="button" data-context-command="verify" data-context-confirm="确认已核对至少两份独立来源，并为此固定版本记录保留原文的决定。" onClick={()=>void run(()=>write("confirmed"))}>确认保留原文</button>
            <label>修订意见 <textarea value={note} onChange={e=>setNote(e.target.value)}/></label>
            <button type="button" disabled={!note.trim()} onClick={()=>void run(()=>write("revised"))}>另记修订意见</button>
          </>}
          {checked && pins.length<2 && <p>还缺一份独立证据，请返回待复核补充。</p>}
          {review.status==="revised" && <p>修订意见 · {d.note}</p>}
          {review.confirmed_for_course && <p>建课时可按疑点名称「{name.trim()}」选择本版决定。</p>}
          <button type="button" data-context-command={editing?"save":"undo"} data-context-confirm={editing?undefined:"将当前决定转回待复核，保留已有证据。"} disabled={incomplete} onClick={()=>void run(()=>write("pending"))}>{editing?"保存待复核":"返回待复核"}</button>
        </>}
      </fieldset>}
    </fieldset>
    {message && <p role="status">{message}</p>}
  </details>;
}

export function MaterialReview(props:Props) {
  const state=useOptionalCoreWorkingState();
  const server=state?.server, doc=props.document;
  if (!server || !doc.source_id || !doc.source_revision || server.recovery_requires_confirmation
      || !["ready","unsaved","saving"].includes(state.status)) return null;
  const scope={workspace_id:server.workspace_id,restore_epoch:server.restore_epoch};
  return <ReviewEditor key={JSON.stringify([scope,doc.document_id,doc.version,doc.content_sha256])} {...props} disabled={props.disabled || state.status==="saving"} scope={scope}/>;
}
