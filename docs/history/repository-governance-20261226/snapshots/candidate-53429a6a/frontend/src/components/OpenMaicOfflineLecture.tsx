import { createPortal } from "react-dom";
import { PenLine } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { ApiError } from "../api/client";
import type { DocumentDto } from "../api/generated/core-contract";
import { checkOfflineSource, prepareOfflineLecture, readOfflineLecture, saveOfflineLecture,
  type OfflineLecture, type LectureText } from "../presentation/offlineLecture";
import type { DocumentPin } from "../presentation/openMaicGeneration";

type Phase = "closed" | "writing" | "preview" | "unknown" | "retry" | "saved";
export type OfflineState = "closed" | "open" | "dirty" | "busy";
const blank: LectureText = {title:"", text:"", speech:""};

// Mounted only for the exact source version and workspace selected in the reader.
export function OpenMaicOfflineLecture({ source, ready, blocked, onState, onStored, onOpen, triggerHost }: {
  triggerHost?:HTMLDivElement|null;
  source:DocumentPin; ready:boolean; blocked:boolean;
  onState:(state:OfflineState)=>void; onStored:(doc:DocumentDto)=>void; onOpen:(doc:DocumentDto)=>void;
}) {
  const [phase,setPhase] = useState<Phase>("closed");
  const [busy,setBusy] = useState(false);
  const [title,setTitle] = useState("");
  const [input,setInput] = useState(blank);
  const [draft,setDraft] = useState<OfflineLecture>();
  const [saved,setSaved] = useState<DocumentDto>();
  const [message,setMessage] = useState("");
  const live = useRef(false), writable = useRef(false), lock = useRef(false);
  useLayoutEffect(()=>{ live.current=true; return ()=>{live.current=false;onState("closed");}; },[onState]);
  useLayoutEffect(()=>{ writable.current=ready&&!blocked; },[ready,blocked]);
  const dirty = phase !== "saved" && Boolean(input.title || input.text || input.speech);
  useLayoutEffect(()=>{
    onState(busy ? "busy" : phase==="closed" ? "closed" : dirty ? "dirty" : "open");
  },[phase,dirty,busy,onState]);

  function close() {
    setPhase("closed");setMessage("");setDraft(undefined);setInput(blank);setSaved(undefined);
  }
  async function run(action:"start"|"preview"|"save"|"check") {
    if (lock.current || blocked || (action==="save" && !ready)) return;
    lock.current=true;setBusy(true);setMessage("");
    let dispatched=false, acknowledged=false;
    try {
      if (action==="start") {
        const name=await checkOfflineSource(source);
        if(live.current){ setTitle(name);setPhase("writing"); }
      } else if(action==="preview") {
        const frozen=await prepareOfflineLecture(source,input);
        if(live.current){setDraft(frozen);setPhase("preview");}
      } else if(draft) {
        const doc=action==="check" ? await readOfflineLecture(draft) : await saveOfflineLecture(draft,()=>{
          if (!live.current || !writable.current) throw new Error("工作区状态已变，请重新核对。");
          dispatched=true;
        },()=>{
          acknowledged=true;
          if(!live.current)throw new Error("工作区已切换，停止读取原工作区的课件。");
        });
        if(!live.current)return;
        if(doc){onStored(doc);setSaved(doc);setPhase("saved");}
        else setPhase("retry");
      }
    } catch(error) {
      if(!live.current)return;
      if(action==="check"){
        setMessage("仍无法核对这次保存。原稿保留，未再次写入。");
      } else if(dispatched){
        if(!acknowledged && error instanceof ApiError && [400,401,403,404,409,422,503].includes(error.status)){
          setMessage(error.status===503 ? "离线课件组件不可用，请检查组件与权限。原稿已保留。"
            : "保存被拒绝，请核对权限、材料版本与内容。原稿已保留。");
        } else {
          setPhase("unknown");
        }
      } else {
        setMessage(action==="preview" && error instanceof Error ? error.message
          : "当前材料或工作区无法核对，请返回阅读页核对原版。未保存。");
      }
    } finally {
      lock.current=false;if(live.current)setBusy(false);
    }
  }
  const disabled=busy||blocked;
  if(phase==="closed"){
    const trigger=<>
      <button type="button" disabled={disabled} onClick={()=>void run("start")}><PenLine size={16}/>手写一页讲解</button>
      {message && <p role="alert">{message}</p>}
    </>;
    return triggerHost ? createPortal(trigger,triggerHost) : trigger;
  }
  return <section className="lesson-builder" aria-label="手写一页讲解">
    <div className="lesson-build-content" aria-busy={busy} style={{overflowWrap:"anywhere"}}>
      <h4>手写一页讲解</h4>
      <div className="lesson-build-state">
        <p>{title} · 材料版本 {source.version}</p>
        <p>仅在本机保存文字课件候选，不调用模型，不记录成绩。手写内容与原文的关系待核对。</p>
      </div>
      {phase==="writing" && <>
        <label>讲解标题<input style={{width:"100%",minWidth:0}} disabled={disabled} value={input.title} onChange={e=>setInput({...input,title:e.target.value})}/></label>
        <label>页面正文<textarea disabled={disabled} value={input.text} onChange={e=>setInput({...input,text:e.target.value})}/></label>
        <label>分段讲解（每行一步）<textarea disabled={disabled} value={input.speech} onChange={e=>setInput({...input,speech:e.target.value})}/></label>
      </>}
      {draft && phase!=="writing" && phase!=="saved" && <section className="offline-lecture-preview" aria-label="离线讲解预览" tabIndex={0}
        style={{minWidth:0,boxSizing:"border-box",maxBlockSize:"min(48dvh,32rem)",overflow:"auto"}}>
        <h5>{draft.frame.outline.title}</h5><p style={{whiteSpace:"pre-wrap"}}>{draft.text}</p>
        {!!draft.frame.actions.length && <ol>{draft.frame.actions.map(action=><li key={action.id}>{action.text}</li>)}</ol>}
      </section>}
      <div className="lesson-build-actions">
      {phase==="writing" && <button className="lesson-build-primary" type="button" disabled={disabled || !input.title.trim() || !input.text.trim()} onClick={()=>void run("preview")}>预览讲解</button>}
      {phase==="preview" && <>
        <button type="button" disabled={disabled} onClick={()=>{setPhase("writing");setMessage("");}}>返回编辑</button>
        <button className="lesson-build-primary" type="button" disabled={disabled||!ready} onClick={()=>void run("save")}>保存离线课件</button>
      </>}
      {(phase==="unknown" || phase==="retry") && <>
        {phase==="unknown" ? <p role="alert">保存结果未确认。请先按原请求核对已存课件。</p>
          : <p>暂未找到此请求的课件。可再次核对，或用同一份原稿和请求编号重试。</p>}
        <button type="button" disabled={disabled} onClick={()=>void run("check")}>核对保存结果</button>
        {phase==="retry" && <button type="button" disabled={disabled||!ready} onClick={()=>void run("save")}>按原请求重试</button>}
      </>}
      {phase==="saved" && saved && <>
        <p role="status">离线课件已保存并读回。{draft?.frame.outline.title}</p>
        <button className="lesson-build-primary" type="button" disabled={disabled} onClick={()=>{close();onOpen(saved);}}>打开已保存课件</button>
      </>}
      {(phase==="preview"||phase==="retry")&&!ready && <p>工作区尚未就绪，请稍后再保存。</p>}
      {busy && <p role="status">正在核对课件…</p>}
      {message && <p role="alert">{message}</p>}
      {phase!=="unknown" && phase!=="retry" && <button type="button" disabled={busy} onClick={close}>
        {phase==="saved" ? "完成" : "放弃手写讲解"}
      </button>}
      </div>
    </div>
  </section>;
}
