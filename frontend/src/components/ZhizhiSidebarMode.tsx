import {useEffect,useMemo,useRef,useState,type FormEvent,type ReactNode} from "react";
import {GUIDE_TASKS,guidePath,guideTask} from "../presentation/guideTasks";
import {guideDirectory} from "../presentation/guideDirectory";
import {createProductExpert,PRODUCT_BUILD,type ProductHelpResult} from "../presentation/zhizhiProductHelp.mjs";

function guideIndex(){
  // The current product's own authoritative directory supplies the rows.
  // The build pin names the verified guide source baseline, not an executing grant.
  try{return createProductExpert({build:PRODUCT_BUILD,guideTasks:GUIDE_TASKS,guideDirectory,directoryMode:"CURRENT_HOST_GUIDE_DIRECTORY"});}
  catch{return null;}
}
function ZhizhiProductHelp({page}:{page?:string}){
  const expert=useMemo(guideIndex,[]);
  const question=useRef<HTMLTextAreaElement>(null);
  const [answer,setAnswer]=useState<ProductHelpResult|null>(null);
  // Do not keep a previous page's guidance or any raw user question.
  useEffect(()=>{setAnswer(null);if(question.current)question.current.value="";},[page]);
  const submit=(event:FormEvent<HTMLFormElement>)=>{
    event.preventDefault();
    const input=question.current;
    if(!input)return;
    const value=input.value.trim();
    input.value="";
    if(!value||!expert){setAnswer(null);return;}
    const currentPage=page&&/^\d{2}$/.test(page)?"P"+page:page;
    setAnswer(expert.ask(value,{surface:"desktop",currentPage}));
  };
  return <section aria-label="知知产品帮助" data-context-native="">
    <h3>产品帮助</h3>
    <p>仅回答星环知识系统的使用、菜单、配置与故障引导。无需模型，不联网、不操作资料或配置。</p>
    {!expert?<p role="alert">产品帮助索引尚未通过校验。请使用现有「本页提示」或 F1。</p>:<>
      <form onSubmit={submit}>
        <label>想了解什么？<textarea ref={question} rows={3} maxLength={700} autoComplete="off" spellCheck={false} placeholder="例如：怎样导入资料？"/></label>
        <button type="submit">查看产品帮助</button>
      </form>
      {answer?<div role="status" aria-live="polite" aria-atomic="true" aria-label="产品帮助结果">
        {answer.help.map(item=>{
          const task=guideTask(item.helpId);
          return <div key={item.helpId}>
            <h4>{item.title}</h4>
            {task?<p>位置：{guidePath(task)}</p>:null}
            {item.steps.map((step,index)=><p key={index}>{step}</p>)}
            <p>{item.why}</p><p>核对：{item.expected}</p><p>出错时：{item.retry}</p>
          </div>;
        })}
        {answer.catalog?<div>{answer.catalog.label?<p>{answer.catalog.label}</p>:null}{answer.catalog.location?<p>登记位置：{answer.catalog.location}</p>:null}{answer.catalog.status?<p>登记说明：{answer.catalog.status}</p>:null}{answer.catalog.permission?<p>权限范围：{answer.catalog.permission}</p>:null}{answer.catalog.fallback?<p>条件不足：{answer.catalog.fallback}</p>:null}</div>:null}
        {answer.notes.map((note,index)=><p key={index}>{note}</p>)}
      </div>:null}
      <p>如需定位实际界面，请使用已有「本页提示」或 F1；这里仅给文字指引，不替你点击。</p>
    </>}
  </section>;
}

/** Only wraps the existing App sidebar. The companion child stays mounted at
 * the same React position. Its component owns all original session and gates. */
export function ZhizhiSidebarMode({page,children}:{page?:string;children:(sidebarHelpHidden:boolean)=>ReactNode}){
  const [mode,setMode]=useState<"help"|"companion">("help");
  const help=mode==="help";
  return <>
    <div className="companion-session-actions" role="group" aria-label="知知模式">
      <button type="button" aria-pressed={help} onClick={()=>setMode("help")}>产品帮助</button>
      <button type="button" aria-pressed={!help} onClick={()=>setMode("companion")}>原伴学会话</button>
    </div>
    {help?<><ZhizhiProductHelp page={page}/><p>原伴学会话保持原状；如需查看、确认或取消已有请求，请切换至原伴学会话。</p></>:null}
    {children(help)}
  </>;
}
