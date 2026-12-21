import { useEffect, useId, useRef, useState } from "react";
import { RawReceiptButton } from "./DiagnosticConsole";
import { AaosDialog } from "../design-system/AaosPrimitives";
import { applyMemory, exportMemory, memoryAttempt, readMemoryContext, readMemoryProfile, type MemoryAttempt, type MemoryCommand } from "../api/characterMemory";
import type { CharacterContext, CharacterProfile } from "../api/generated/core-contract";
import { sameValue } from "../presentation/exchangeProof";

const memoryChange="archeaxis-memory-change";
function MemoryPreview({profile}:{profile:CharacterProfile}){
  const [preview,setPreview]=useState<CharacterContext|"loading"|"failed"|null>(null);
  const trigger=useRef<HTMLButtonElement>(null);
  const generation=useRef(0);
  const id=useId();
  function close(){generation.current++;setPreview(null);}
  useEffect(()=>{
    // Retained routes hide their children without unmounting them.
    const observer=new MutationObserver(close);
    for(let node=trigger.current?.parentElement;node;node=node.parentElement){
      observer.observe(node,{attributes:true,attributeFilter:["hidden","open","inert"]});
    }
    window.addEventListener(memoryChange,close);
    window.addEventListener("blur",close);
    return ()=>{
      generation.current++;
      window.removeEventListener(memoryChange,close);
      window.removeEventListener("blur",close);
      observer.disconnect();
    };
  },[]);
  async function open(){
    const request=++generation.current;
    setPreview("loading");
    try{
      const value=await readMemoryContext(profile);
      if(request===generation.current)setPreview(value);
    }catch{
      if(request===generation.current)setPreview("failed");
    }
  }
  return <>
    <button type="button" className="tide-primary" ref={trigger} aria-expanded={!!preview} aria-controls={preview?id:undefined}
      onClick={()=>preview?close():void open()}>{preview?"收起记忆预览":"预览小栖可用记忆"}</button>
    {preview?<section id={id} className="tide-memory-preview" aria-label="小栖可用记忆" tabIndex={0}>
      {preview==="loading"?<p role="status">正在核对已保存的记忆…</p>
        :preview==="failed"?<p role="alert">无法核对可用记忆，请重新读取当前档案后再试。</p>
        :!preview.enabled?<p>记忆已停用，新对话不会带入偏好、学习目标或获准记忆。</p>
        :<>
          <p>对话可用的已保存内容 · v{preview.revision} · 不包含未保存的修改</p>
          <p>偏好：{preview.preferences||"未填写"}</p>
          <p>学习目标：{preview.learning_goals||"未填写"}</p>
          {preview.approved_memories.length?<ul>{preview.approved_memories.map(row=>
            <li key={row.id}><p>{row.text}</p><p>来源：{row.provenance}</p></li>)}</ul>:<p>暂无获准记忆。</p>}
          <p>这些内容只用于个人偏好，不授予操作权限，也不会自动成为知识。</p>
        </>}
    </section>:null}
  </>;
}

/** Human-controlled product memory; no chat extraction, model call or second knowledge store. */
export function CharacterMemoryPanel() {
  const [profile,setProfile]=useState<CharacterProfile|null>(null);
  const [preferences,setPreferences]=useState(""), [goals,setGoals]=useState("");
  const [memoryText,setMemoryText]=useState(""), [provenance,setProvenance]=useState(""), [editing,setEditing]=useState<string|null>(null);
  const [pending,setPending]=useState<MemoryAttempt|null>(null), [observed,setObserved]=useState<CharacterProfile|null>(null);
  const [busy,setBusy]=useState(false), [message,setMessage]=useState(""), [failed,setFailed]=useState(false), [error,setError]=useState<unknown>(null);
  const [forgetTarget,setForgetTarget]=useState<string|null>(null), [forgetOpen,setForgetOpen]=useState(false);
  const mounted=useRef(false), epoch=useRef(0), lock=useRef<number|null>(null), initialized=useRef(false), serial=useRef(0), sentSerial=useRef(0);
  const owner=useId();
  const forgetOrigin=useRef<HTMLButtonElement|null>(null);
  const selected=profile?.memories.find(row=>row.id===editing);
  const memoryDirty=editing?memoryText!==selected?.text||provenance!==selected?.provenance:!!memoryText||!!provenance;
  const dirty=!!pending||!!profile&&(preferences!==profile.preferences||goals!==profile.learning_goals)||memoryDirty;
  function note(text:string,failed=false,reason?:unknown){setMessage(text);setFailed(failed);setError(reason??null);}
  useEffect(()=>{window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty",{detail:{owner,dirty}}));},[owner,dirty]);
  useEffect(()=>{mounted.current=true;void refresh();return()=>{mounted.current=false;epoch.current++;lock.current=null;window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty",{detail:{owner,dirty:false}}));};},[]);
  async function task(work:(request:number)=>Promise<void>){
    if(lock.current!==null)return;const request=++epoch.current;lock.current=request;setBusy(true);
    try{await work(request);}catch(reason){if(mounted.current&&request===epoch.current)note("操作未确认，已保留输入。",true,reason);}
    finally{if(lock.current===request)lock.current=null;if(mounted.current&&request===epoch.current)setBusy(false);}
  }
  const current=(request:number)=>mounted.current&&request===epoch.current;
  async function refresh(){await task(async request=>{
    const value=await readMemoryProfile();if(!current(request))return;
    setProfile(value);
    if(!initialized.current||preferences===profile?.preferences)setPreferences(value.preferences);
    if(!initialized.current||goals===profile?.learning_goals)setGoals(value.learning_goals);
    initialized.current=true;
    note("已读取档案，保留本地编辑。");
  });}
  function finish(attempt:MemoryAttempt,value:CharacterProfile){
    setProfile(value);setPending(null);setObserved(null);
    if(serial.current===sentSerial.current){
      if(attempt.body.command.operation==="profile"){setPreferences(value.preferences);setGoals(value.learning_goals);}
      if(["remember","correct"].includes(attempt.body.command.operation)){setEditing(null);setMemoryText("");setProvenance("");}
    }
    note(attempt.forgotten.length?"已移除记忆，原聊天和备份保留。":"已保存并核对更改。");
  }
  async function write(command:MemoryCommand){
    if(!profile||pending||lock.current)return;
    let attempt:MemoryAttempt;
    try{attempt=memoryAttempt(profile,command);}catch{note("请检查内容长度和来源。",true);return;}
    sentSerial.current=serial.current;setPending(attempt);setObserved(null);setForgetOpen(false);
    await task(async request=>{
      window.dispatchEvent(new Event(memoryChange));
      try{await applyMemory(attempt);}finally{window.dispatchEvent(new Event(memoryChange));}
      if(!current(request))return;
      const value=await readMemoryProfile();if(!current(request))return;
      if(!sameValue(value,attempt.expected))throw new Error("MEMORY_READBACK_MISMATCH");
      finish(attempt,value);
    });
  }
  async function reconcile(){if(!pending)return;const attempt=pending;await task(async request=>{
    const value=await readMemoryProfile();if(!current(request))return;
    if(sameValue(value,attempt.expected)){finish(attempt,value);return;}
    if(sameValue(value,attempt.base)){setProfile(value);setPending(null);setObserved(null);note("原版本未变，请核对文字再提交。",true);return;}
    setObserved(value);note("当前版本与提交不符，请核对。",true);
  });}
  function adoptObserved(){
    if(!observed||!pending||lock.current)return;
    if(observed.workspace_id!==pending.base.workspace_id||observed.restore_epoch!==pending.base.restore_epoch){note("工作区已变化，无法采用此版本。",true);return;}
    setProfile(observed);setPending(null);setObserved(null);note("已采用当前版本，原操作仍待核对。",true);
  }
  function editMemory(id:string){
    if(!profile||pending||lock.current)return;
    if(memoryDirty&&id!==editing){note("请先保存或取消当前编辑。",true);return;}
    const row=profile.memories.find(item=>item.id===id);if(!row)return;
    setEditing(id);setMemoryText(row.text);setProvenance(row.provenance);serial.current++;
  }
  async function download(){if(!profile)return;const identity=profile;await task(async request=>{
    const value=await exportMemory();if(!current(request))return;
    if(value.profile.workspace_id!==identity.workspace_id||value.profile.restore_epoch!==identity.restore_epoch)throw new Error("MEMORY_EXPORT_IDENTITY_CHANGED");
    const url=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:"application/json"}));
    try{const link=document.createElement("a");link.href=url;link.download=`archeaxis-memory-v${value.profile.revision}.json`;link.click();}finally{URL.revokeObjectURL(url);}
    note(`当前记忆已导出到本地 JSON · v${value.profile.revision}`);
  });}
  const disabled=busy||!!pending||!profile;
  return <section className="ui-content-panel tide-memory" aria-label="角色档案与获准记忆">
    <details><summary>查看说明</summary><p>启用后，陪伴风格会参考你保存的偏好和记忆。</p><p>记忆不授予权限，也不会自动成为知识。</p></details>
    <button disabled={busy||!!pending} onClick={()=>void refresh()}>读取当前档案与记忆</button>
    {message?<p role={failed?"alert":"status"}>{message}</p>:null}{error!=null?<RawReceiptButton label="记忆操作失败" payload={error}/>:null}
    {profile?<><p>当前存储 v{profile.revision} · {profile.enabled?"记忆已启用":"记忆已停用"} · {profile.memories.length} 条获准记忆</p>
      <details><summary>核对当前已存储档案</summary><p style={{whiteSpace:"pre-wrap"}}>偏好：{profile.preferences||"未填写"}</p><p style={{whiteSpace:"pre-wrap"}}>学习目标：{profile.learning_goals||"未填写"}</p></details>
      <button disabled={disabled} onClick={()=>void write({operation:profile.enabled?"disable":"enable"})}>{profile.enabled?"停用陪伴记忆":"明确启用陪伴记忆"}</button>
      <button disabled={busy} onClick={()=>void download()}>导出当前记忆 JSON</button>
      {!disabled?<MemoryPreview profile={profile}/>:null}
      <div className="tide-ai-pair tide-memory-forms">
      <form className="tide-ai-panel" onSubmit={event=>{event.preventDefault();void write({operation:"profile",preferences,learning_goals:goals});}} aria-label="编辑角色档案">
        <h3>角色档案</h3>
        <fieldset className="tide-ai-body" disabled={disabled}>
        <label>角色偏好<textarea value={preferences} onChange={event=>{serial.current++;setPreferences(event.target.value);}}/></label>
        <label>学习目标<textarea value={goals} onChange={event=>{serial.current++;setGoals(event.target.value);}}/></label>
        </fieldset>
        <div className="tide-ai-actions"><button type="submit" className="tide-primary" disabled={disabled}>保存并核对档案</button></div>
      </form>
      <form className="tide-ai-panel" aria-label="编辑获准记忆" onSubmit={event=>{event.preventDefault();void write({operation:editing?"correct":"remember",memory:{id:editing??`memory_${crypto.randomUUID()}`,text:memoryText,provenance}});}}>
        <h3>{editing?selected?"纠正此条记忆":"纠正此条记忆（原记录已移除）":"明确记住一条"}</h3>
        <fieldset className="tide-ai-body" disabled={disabled}>
        <label>记忆内容<textarea value={memoryText} onChange={event=>{serial.current++;setMemoryText(event.target.value);}}/></label><label>记忆来源<input value={provenance} onChange={event=>{serial.current++;setProvenance(event.target.value);}}/></label>
        </fieldset>
        <div className="tide-ai-actions">
        <button type="submit" className="tide-primary" disabled={disabled}>{editing?"保存并核对纠正":"保存并核对这条记忆"}</button><button type="button" disabled={disabled} onClick={()=>{serial.current++;setEditing(null);setMemoryText("");setProvenance("");}}>取消此条本地编辑</button>
      </div></form>
      </div>
      <ul className="tide-memories" aria-label="已保存的获准记忆">{profile.memories.map(row=><li key={row.id}><article aria-label={`获准记忆 ${row.id}`}><p style={{whiteSpace:"pre-wrap"}}>{row.text}</p><p>来源：{row.provenance}</p><button disabled={disabled} onClick={()=>editMemory(row.id)}>纠正此条</button><button disabled={disabled} onClick={event=>{forgetOrigin.current=event.currentTarget;setForgetTarget(row.id);setForgetOpen(true);}}>审阅遗忘此条</button></article></li>)}</ul>
      <AaosDialog role="alertdialog" title="确认遗忘获准记忆" description="仅移除记忆，保留偏好、学习目标、原聊天和备份。" open={forgetOpen} onOpenChange={open=>{if(!busy)setForgetOpen(open);}} onCloseAutoFocus={event=>{const origin=forgetOrigin.current;if(origin?.isConnected&&!origin.disabled){event.preventDefault();origin.focus();}}} trigger={<button disabled={disabled||!profile.memories.length} onClick={event=>{forgetOrigin.current=event.currentTarget;setForgetTarget(null);}}>审阅遗忘全部记忆</button>}><p>{forgetTarget?`遗忘“${profile.memories.find(row=>row.id===forgetTarget)?.text.slice(0,48)??"所选记忆"}”？`:`遗忘全部 ${profile.memories.length} 条记忆？`}</p><button disabled={disabled} onClick={()=>void write(forgetTarget?{operation:"forget",id:forgetTarget}:{operation:"forget_all"})}>确认遗忘</button><button disabled={busy} onClick={()=>setForgetOpen(false)}>取消遗忘</button></AaosDialog>
    </>:null}
    {pending?<><p role="status">变更待核对，不会自动重发。</p><button disabled={busy} onClick={()=>void reconcile()}>核对未确认变更</button>{observed?<><p>已读当前存储 v{observed.revision} · {observed.memories.length}  条 · 原提交预期 v{pending.expected.revision}。</p><button disabled={busy} onClick={adoptObserved}>采用当前版本并保留本地编辑</button></>:null}</>:null}
  </section>;
}
