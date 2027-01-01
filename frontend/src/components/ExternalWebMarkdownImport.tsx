import { useEffect, useRef, useState } from "react";
import { AaosButton } from "../design-system/AaosPrimitives";
import { prepareExternalWebMarkdown, type PreparedWebMarkdown, type ReportedWebMarkdown } from "../presentation/externalWebMarkdown";
import "./external-web-markdown.css";

const empty:ReportedWebMarkdown={sourceUrl:"",capturedAt:"",originalSha256:"",markdown:""};
const MAX_PREVIEW=12000;
/** An opt-in staging view; nothing is persisted or sent until explicit confirmation. */
export function ExternalWebMarkdownImport({disabled,confirmedSha,onImport}:{
  disabled:boolean;confirmedSha?:string;onImport:(snapshot:PreparedWebMarkdown)=>void;
}){
  const [input,setInput]=useState(empty);
  const [preview,setPreview]=useState<PreparedWebMarkdown|null>(null);
  const [error,setError]=useState("");
  const [preparing,setPreparing]=useState(false);
  const generation=useRef(0);
  useEffect(()=>()=>{++generation.current},[]);
  function update<K extends keyof ReportedWebMarkdown>(key:K,value:ReportedWebMarkdown[K]){
    ++generation.current;setPreparing(false);setPreview(null);setError("");
    setInput(previous=>({...previous,[key]:value}));
  }
  async function prepare(){
    if(disabled||preparing)return;
    const ticket=++generation.current;setPreparing(true);setError("");setPreview(null);
    try {
      const ready=await prepareExternalWebMarkdown(input);
      if(ticket===generation.current)setPreview(ready);
    }catch(e){
      if(ticket===generation.current)setError(e instanceof Error?e.message:"无法计算本次整理稿，未导入。");
    }finally{if(ticket===generation.current)setPreparing(false);}
  }
  return <details className="exchange-external-web">
    <summary>导入已清洗网页整理稿</summary>
    <p>粘贴外部工具已经清洗的 Markdown 和来源声明。只在本地预览与保存，不抓取网址，不执行网页脚本、不自动发送给 AI。</p>
    <fieldset disabled={disabled||preparing} className="exchange-external-web-fields">
      <legend>提供者声明（未独立验证）</legend>
      <label>来源网址（HTTP/HTTPS）<input type="text" inputMode="url" value={input.sourceUrl} onChange={e=>update("sourceUrl",e.target.value)} placeholder="https://example.invalid/article" /></label>
      <label>采集时间（含时区）<input type="text" value={input.capturedAt} onChange={e=>update("capturedAt",e.target.value)} placeholder="2027-01-01T09:30:00+08:00" /></label>
      <label>原网页 SHA-256（外方声明）<input type="text" value={input.originalSha256} onChange={e=>update("originalSha256",e.target.value)} placeholder="64 位十六进制摘要" /></label>
      <label>已清洗 Markdown 正文<textarea rows={6} value={input.markdown} onChange={e=>update("markdown",e.target.value)} placeholder="粘贴已清洗结果（最多 4 MiB）" /></label>
      <small>请确认网址不含私人信息或访问凭据；未知采集时间、摘要不能代填。无法确认时可使用普通文件导入。</small>
      <AaosButton variant="secondary" onClick={()=>void prepare()}>预览本次整理稿</AaosButton>
    </fieldset>
    {preparing&&<p role="status">正在核对文本指纹…</p>}
    {error&&<p role="alert">{error}</p>}
    {preview?<section className="exchange-external-web-preview" aria-label="网页整理稿预览">
      <h4>将保存为本地 Markdown 整理稿</h4>
      <p>文件：{preview.name} · {preview.bytes.toLocaleString()} 字节</p>
      <p>整理稿实际 SHA-256：<code>{preview.envelopeSha256}</code></p>
      <pre aria-label="整理稿纯文本预览" tabIndex={0}>{preview.text.slice(0,MAX_PREVIEW)}</pre>
      {preview.text.length>MAX_PREVIEW&&<p>预览仅显示前 {MAX_PREVIEW} 个字符，完整文本保持不变并参与指纹校验。</p>}
      <p>保存只确认这份 Markdown 整理稿的字节，不确认原网页真实性、外方采集声明或 AI 使用权限。</p>
      <AaosButton variant="primary" disabled={disabled||confirmedSha===preview.envelopeSha256} onClick={()=>onImport(preview)}>
        {confirmedSha===preview.envelopeSha256?"本整理稿已确认保存":"确认导入本整理稿"}
      </AaosButton>
    </section>:null}
  </details>;
}
