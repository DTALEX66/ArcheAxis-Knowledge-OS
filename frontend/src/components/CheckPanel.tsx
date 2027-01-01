import { useEffect, useId, useRef, useState } from "react";
import { ApiError } from "../api/client";
import { coreCommand } from "../api/core";
import { RawReceiptButton } from "./DiagnosticConsole";
import { assertCoreDto, type DocumentDto, type DocumentCheckDto, type DocumentChecksDto, type RevisionBasisDto } from "../api/generated/core-contract";

const labels: Record<string,string> = {pending:"等待核验",unverified:"未核验",uncertain:"不确定",original_unclear:"原件不清晰",conflicting:"存在冲突",failed:"核验失败",faithful:"识别忠实",mismatch:"识别不一致",supported:"有依据支持",refuted:"依据不支持",passed:"核验通过"};
function usageLabel(receipt:unknown):string {
  const tokens=receipt&&typeof receipt==="object"&&!Array.isArray(receipt)?(receipt as Record<string,unknown>).tokens_used:undefined;
  return Number.isSafeInteger(tokens)&&Number(tokens)>=0?`${String(tokens)} tokens`:"未知";
}
function requireEgressPreview(value:DocumentCheckDto,item:DocumentCheckDto,document:DocumentDto,requestId:string):void {
  const plan=value.egress_plan as Record<string,unknown>|undefined;
  const material=plan?.document_text as {text?:unknown;bytes?:unknown;sha256?:unknown}|undefined;
  const configuration=plan?.configuration as {endpoint?:unknown;model?:unknown;model_selection?:Record<string,unknown>}|undefined;
  const selected=configuration?.model_selection;
  if(selected&&(selected.purpose!=="document_check"||selected.lane!=="deep"||typeof selected.model!=="string"||configuration?.model!=="openai/"+selected.model))throw new Error("egress model identity unconfirmed");
  if(value.check_id!==requestId||value.document_id!==document.document_id||value.version!==document.version
    ||value.content_sha256!==document.content_sha256||value.dimension!==item.dimension||value.provider_mode!=="cloud"
    ||value.status!=="pending"||value.execution_verified!==false||value.execution_state!=="not_executed"
    ||typeof value.egress_sha256!=="string"||!/^[a-f0-9]{64}$/.test(value.egress_sha256)
    ||plan?.schema!=="archeaxis.document-check-egress/v1"||plan.document_id!==document.document_id
    ||plan.version!==document.version||plan.content_sha256!==document.content_sha256||plan.request_check_id!==requestId
    ||plan.purpose!==item.dimension||typeof plan.model_destination!=="string"||!plan.model_destination.startsWith("https://")
    ||configuration?.endpoint!==plan.model_destination||!["selected_text","full_saved_snapshot"].includes(String(plan.scope))
    ||typeof material?.text!=="string"||new TextEncoder().encode(material.text).length!==material.bytes||Number(material.bytes)>64000
    ||typeof material.sha256!=="string"||!/^[a-f0-9]{64}$/.test(material.sha256)
    ||(plan.scope==="selected_text"?(item.dimension!=="professional_basis"||!material.text.trim()||!document.text_projection.includes(material.text)):material.text!==document.text_projection)
    ||plan.usage!=="unknown"||plan.cost!=="unknown"
    ||(plan.search_query??null)!==(item.search_query??null)
    ||plan.search_destination!==(item.search_query?"https://lite.duckduckgo.com/lite/":null))throw new Error("egress preview unconfirmed");
}
// Checks transport execution separately from the model's dimension-specific verdict.
export function checkExecutionLabel(value:DocumentCheckDto):string {
  if(value.execution_verified===false&&value.execution_state==="not_executed"&&value.status==="failed"&&value.reason==="not_configured")return "执行尝试已记录为失败：核验引擎未配置；没有发生云端核验。正文仍可保存。";
  if(value.execution_verified===false&&value.execution_state==="running"&&value.status==="pending")return "核验任务正在执行；尚无结论。正文仍可保存。";
  if(value.execution_verified===false&&value.execution_state==="failed"&&value.status==="failed"&&value.reason==="egress_withdrawn")return "申请已撤回，已发出的材料无法收回。";
  if(value.execution_verified===false&&value.execution_state==="failed"&&value.status==="failed"&&typeof value.reason==="string"&&value.reason.trim())return `核验执行失败：${value.reason}；不会把失败当作内容判断。正文仍可保存。`;
  const allowed=value.dimension==="recognition_fidelity"?["faithful","mismatch","uncertain","original_unclear","conflicting"]:["supported","refuted","uncertain","conflicting"];
  const engine=value.engine_receipt as Record<string,unknown>|null;
  if(value.execution_verified!==true||value.execution_state!=="executed"||!allowed.includes(value.status)||!engine
    ||["provider","requested_model","model"].some(field=>typeof engine[field]!=="string"||!String(engine[field]).trim()||/^(unknown|unverified)$/i.test(String(engine[field])))
    ||engine.finish_reason!=="stop"||![engine.prompt_sha256,engine.response_sha256].every(hash=>typeof hash==="string"&&/^[a-f0-9]{64}$/i.test(hash))
    ||(engine.tokens_used!==null&&(!Number.isSafeInteger(engine.tokens_used)||Number(engine.tokens_used)<0))||!Array.isArray(value.retrieval_receipts))throw new Error("unverified execution receipt");
  const scope=(value.egress_plan as {scope?:unknown}|undefined)?.scope;
  return `真实核验任务已执行：${labels[value.status]}；${value.dimension==="recognition_fidelity"?"识别忠实度":"专业依据"}与真人认可分别记录。${scope==="selected_text"?"核验结论只适用于所选片段，不代表全文。":""}正文仍可保存。`;
}
function requestKey(item:DocumentCheckDto) {
  const id=item.event_kind==="egress_control"?item.target_request_check_id:item.request_check_id??item.check_id;
  return JSON.stringify([item.document_id,item.version,item.content_sha256,item.dimension,id]);
}
function isWithdrawal(item:DocumentCheckDto) {
  return item.event_kind==="egress_control"&&item.control==="withdraw_request"&&!!item.target_request_check_id?.trim()
    &&!!item.check_id.trim()&&item.check_id!==item.target_request_check_id&&item.execution_state==="withdrawn"
    &&item.actor==="human"&&item.provider_mode==="cloud"&&item.status==="unverified"&&item.reason==="egress_withdrawn"
    &&item.execution_verified===false&&item.attempt_id==null&&item.request_check_id==null;
}
export function CheckPanel({document,onRevisionBasis}:{document:DocumentDto;onRevisionBasis:(basis:RevisionBasisDto)=>void}) {
  const identity=`${document.document_id}:${document.version}:${document.content_sha256}`;
  const currentIdentity=useRef(identity);currentIdentity.current=identity;
  const executionGeneration=useRef(0);
  const readGeneration=useRef(0);
  const [result,setResult]=useState<DocumentChecksDto|null>(null);
  const [withdrawals,setWithdrawals]=useState<Record<string,"acknowledged"|"unknown">>({});
  const incomplete=!!result&&(result.checks_capped||result.next_offset!=null);
  const states:Record<string,"acknowledged"|"unknown"|"confirmed">={...withdrawals};
  const latestAttempt=new Map<string,string>();
  for(const row of result?.checks??[]) {
    const key=requestKey(row);
    if(row.event_kind==="egress_control"&&states[key]!=="confirmed")states[key]=isWithdrawal(row)?"confirmed":"unknown";
    if(typeof row.attempt_id==="string")latestAttempt.set(key,row.attempt_id);
  }
  function mayExecute(item:DocumentCheckDto) {
    const key=requestKey(item);
    if(incomplete||states[key]||item.provider_mode!=="cloud"||item.local_only===true||item.event_kind==="egress_control")return false;
    return !item.attempt_id?!latestAttempt.has(key):item.status==="failed"&&latestAttempt.get(key)===item.attempt_id;
  }
  const [version,setVersion]=useState(String(document.version));
  const [failure,setFailure]=useState<{label:string;origin:unknown}|null>(null);
  const [message,setMessage]=useState(""); const [busy,setBusy]=useState(false);
  const [reason,setReason]=useState(""); const [position,setPosition]=useState("");
  const [searchQuery,setSearchQuery]=useState("");
  const [selectedText,setSelectedText]=useState("");
  const [localOnly,setLocalOnly]=useState(false);
  const requestScopeId=useId();
  const [controlBusy,setControlBusy]=useState(false);
  const [pendingEgress,setPendingEgress]=useState<{item:DocumentCheckDto;preview:DocumentCheckDto}|null>(null);
  const [basis,setBasis]=useState(""); const [job,setJob]=useState(""); const [hash,setHash]=useState("");
  const [statuses,setStatuses]=useState({recognition_fidelity:"uncertain",professional_basis:"uncertain"}); const [rationale,setRationale]=useState("");
  async function read(target:number,offset=0) {
    setFailure(null);
    const boundIdentity=identity;const generation=++readGeneration.current;
    const value=await coreCommand<DocumentChecksDto>("document_checks",{document_id:document.document_id,version:target,offset});
    assertCoreDto("DocumentChecksDto",value);
    if(value.document_id!==document.document_id||value.version!==target
      ||(target===document.version&&value.content_sha256!==document.content_sha256))throw new Error("check identity mismatch");
    if(currentIdentity.current!==boundIdentity||readGeneration.current!==generation)return;
    // The Core returns an ascending page. A later page can withdraw a request on the first one.
    let page=value;
    if(offset) {
      if(!result||result.document_id!==value.document_id||result.version!==target
        ||result.content_sha256!==value.content_sha256||result.next_offset!==offset)throw new Error("check page mismatch");
      page={...value,checks:[...result.checks,...value.checks]};
    }
    if((page.next_offset!=null&&page.next_offset<=offset)||new Set(page.checks.map(row=>row.check_id)).size!==page.checks.length)
      throw new Error("check sequence mismatch");
    setPendingEgress(null);
    setResult(page);
    if(!page.checks_capped&&page.next_offset==null)setWithdrawals(previous=>{
      const next={...previous};
      for(const row of page.checks)if(next[requestKey(row)]==="unknown")delete next[requestKey(row)];
      return next;
    });
  }
  useEffect(()=>{let alive=true;executionGeneration.current++;const generation=++readGeneration.current;setWithdrawals({});setFailure(null);setBusy(false);setControlBusy(false);setPendingEgress(null);setSelectedText("");setLocalOnly(false);setMessage("");setResult(null);setVersion(String(document.version));
    coreCommand<DocumentChecksDto>("document_checks",{document_id:document.document_id,version:document.version}).then(value=>{
      assertCoreDto("DocumentChecksDto",value);
      if(value.document_id!==document.document_id||value.version!==document.version||value.content_sha256!==document.content_sha256)throw new Error("check identity mismatch");
      if(alive&&readGeneration.current===generation)setResult(value);
    }).catch(error=>{if(alive&&readGeneration.current===generation){setFailure({label:"核验记录读取错误",origin:error});setMessage("核验记录暂未读取，正文仍可保存。");}});return()=>{alive=false;};
  },[document.document_id,document.version,document.content_sha256]);
  async function record(dimension:DocumentCheckDto["dimension"],mode:"manual"|"cloud") {
    const boundIdentity=identity;
    setBusy(true);
    try {
      const value=await coreCommand<DocumentCheckDto>("document_check_record",{document_id:document.document_id,body:{version:document.version,dimension,provider_mode:mode,
        ...(mode==="cloud"&&searchQuery.trim()?{search_query:searchQuery}:{}),
        ...(mode==="cloud"&&localOnly?{local_only:true}:{}),
        ...(mode==="manual"?{status:statuses[dimension]}:{}),...(reason.trim()?{reason:reason.trim()}:{}),...(position.trim()?{position:{description:position.trim()}}:{}),
        ...(basis.trim()?{basis:basis.trim()}:{}),...(job.trim()?{recognition_job_id:job.trim()}:{}),...(hash.trim()?{recognition_result_sha256:hash.trim()}:{}),
      }});
      assertCoreDto("DocumentCheckDto",value);
      if(currentIdentity.current!==boundIdentity)return;
      if(value.document_id!==document.document_id||value.version!==document.version||value.dimension!==dimension||value.provider_mode!==mode
        ||(mode==="cloud"&&localOnly!==(value.local_only===true)))throw new Error("check identity mismatch");
      setVersion(String(document.version));
      // The write already succeeded and is durable; a failed readback must not announce it as unconfirmed.
      setMessage(mode==="cloud"&&localOnly?"仅本地申请已记录。":mode==="cloud"&&!value.execution_verified?"申请已记录；云端核验尚未执行。":"核验记录已保存；不会替代知识认可。");
      try { await read(document.version); } catch(error) { if(currentIdentity.current!==boundIdentity)return;setFailure({label:"核验记录读回错误",origin:error});setMessage("核验记录已保存；但记录回读未完成，可稍后重新读取。"); }
    } catch(error) {
      if(currentIdentity.current!==boundIdentity)return;
      setFailure({label:"核验记录保存错误",origin:error});
      setMessage(mode==="cloud"&&localOnly?"仅本地限制未确认，请先读回记录。":"核验记录未确认，请先读回记录。正文仍可保存。");
    }finally{if(currentIdentity.current===boundIdentity)setBusy(false);}
  }
  async function withdraw(item:DocumentCheckDto) {
    const boundIdentity=identity;
    const requestId=typeof item.request_check_id==="string"?item.request_check_id:item.check_id;
    const key=requestKey(item);
    if(controlBusy||incomplete||states[key])return;
    readGeneration.current++;
    setControlBusy(true);setPendingEgress(null);setFailure(null);
    try {
      const value=await coreCommand<DocumentCheckDto>("document_check_execute",{document_id:document.document_id,body:{check_id:requestId,expected_content_sha256:item.content_sha256,withdraw:true}});
      assertCoreDto("DocumentCheckDto",value);
      if(!isWithdrawal(value)||requestKey(value)!==key||value.target_request_check_id!==requestId)
        throw new Error("withdrawal receipt unconfirmed");
      if(currentIdentity.current!==boundIdentity)return;
      executionGeneration.current++;setBusy(false);setPendingEgress(null);
      setWithdrawals(previous=>({...previous,[key]:"acknowledged"}));
      setMessage("");
      try {await read(item.version);}catch(error){
        if(currentIdentity.current===boundIdentity)setFailure({label:"撤回申请读回错误",origin:error});
      }
    }catch(error){
      if(currentIdentity.current!==boundIdentity)return;
      setFailure({label:"撤回申请错误",origin:error});
      executionGeneration.current++;setBusy(false);setPendingEgress(null);
      setWithdrawals(previous=>({...previous,[key]:"unknown"}));setMessage("");
    }
    finally {if(currentIdentity.current===boundIdentity)setControlBusy(false);}
  }
  async function execute(item:DocumentCheckDto,confirmed?:DocumentCheckDto) {
    if(controlBusy||busy||!mayExecute(item)||item.version!==document.version||item.content_sha256!==document.content_sha256)return;
    setPendingEgress(null);
    setFailure(null);
    const boundIdentity=identity;const generation=++executionGeneration.current;
    const current=()=>currentIdentity.current===boundIdentity&&executionGeneration.current===generation;
    setBusy(true);
    try {
      const requestId=typeof item.request_check_id==="string"?item.request_check_id:item.check_id;
      const retryId=typeof item.attempt_id==="string"?item.attempt_id:undefined;
      const frozenPlan=confirmed?.egress_plan as {scope?:string;document_text?:{text?:string}}|undefined;
      const selection=confirmed?(frozenPlan?.scope==="selected_text"?frozenPlan.document_text?.text:undefined):item.dimension==="professional_basis"?selectedText||undefined:undefined;
      const value=await coreCommand<DocumentCheckDto>("document_check_execute",{document_id:document.document_id,body:{check_id:requestId,expected_content_sha256:document.content_sha256,...(retryId?{retry_of_task_id:retryId}:{}),...(selection?{selected_text:selection}:{}),...(confirmed?{confirmed_egress_sha256:confirmed.egress_sha256}:{preview:true})}});
      assertCoreDto("DocumentCheckDto",value);
      if(!confirmed) {
        requireEgressPreview(value,item,document,requestId);
        if(current())setPendingEgress({item,preview:value});
        return;
      }
      if(current())setPendingEgress(null);
      if(value.document_id!==document.document_id||value.version!==document.version||value.content_sha256!==document.content_sha256||value.dimension!==item.dimension||value.provider_mode!=="cloud"||value.request_check_id!==requestId||typeof value.attempt_id!=="string"||value.retry_of_task_id!==(retryId??null))throw new Error("execution identity mismatch");
      const executionMessage=checkExecutionLabel(value);
      const refreshed=await coreCommand<DocumentChecksDto>("document_checks",{document_id:document.document_id,version:document.version});
      assertCoreDto("DocumentChecksDto",refreshed);
      if(refreshed.document_id!==document.document_id||refreshed.version!==document.version||refreshed.content_sha256!==document.content_sha256)throw new Error("execution readback identity mismatch");
      if(!current())return;setResult(refreshed);setMessage(executionMessage);
    } catch(error) {if(current()){setFailure({label:"核验执行错误",origin:error});setMessage(error instanceof ApiError&&["文档核验模型已禁用，请在设置 → 模型与连接中调整。","文档核验深度模型未绑定，请在设置 → 模型与连接中配置。","所选模型尚未接入专业核验；请在设置中选择支持的云端 OpenAI 兼容模型。","模型配置无法读取；没有开始核验。"].includes(error.message)?error.message:"执行回执未确认，请先读回版本记录。正文仍可保存。");}} finally {if(current())setBusy(false);}
  }
  const previewPlan=pendingEgress?.preview.egress_plan as Record<string,unknown>|undefined;
  const previewModel=previewPlan?.configuration as {model?:string;model_selection?:{model?:string}}|undefined;
  const previewText=previewPlan?.document_text as {text?:string}|undefined;
  const previewOriginal=previewPlan?.original as {name?:string;bytes?:number}|null|undefined;
  const previewRecognition=previewPlan?.recognition as {text?:string}|null|undefined;
  return <section aria-label="内容核验"><h4>内容核验</h4><p>核验与笔记保存独立；核验通过不等同人工认可。</p>
    {pendingEgress&&mayExecute(pendingEgress.item)&&pendingEgress.preview.document_id===document.document_id&&pendingEgress.preview.version===document.version&&pendingEgress.preview.content_sha256===document.content_sha256?<section aria-label="本次外发确认">
      <h5>确认本次材料与目的地</h5><p>{previewPlan?.scope==="selected_text"?"本次只发送所选正文片段；核验结论只适用于该片段。":"本次发送完整的已保存正文；识别核验还包含原件和识别结果。"}用量和费用未知。取消不会发送材料。</p>
      <p>模型服务：{String(previewPlan?.model_destination??"未知")}</p>
      {previewModel?.model&&<p>本次固定模型：{previewModel.model_selection?.model??previewModel.model}</p>}
      <p>公开查询：{String(previewPlan?.search_query??"不进行公开检索")}</p>
      {previewPlan?.search_destination?<p>搜索服务：{String(previewPlan.search_destination)}；还会读取检索结果中的公开网页。</p>:null}
      <details><summary>查看将发送的正文</summary><pre>{previewText?.text}</pre></details>
      {previewOriginal?<p>完整原件：{previewOriginal.name} · {previewOriginal.bytes} 字节；PDF 会转为全部页面图像，超出处理限额时拒绝。</p>:null}
      {previewRecognition?<details><summary>查看将发送的识别结果</summary><pre>{previewRecognition.text}</pre></details>:null}
      <RawReceiptButton label="外发计划与指纹" payload={pendingEgress.preview}/>
      <button disabled={busy} onClick={()=>void execute(pendingEgress.item,pendingEgress.preview)}>确认这些材料并执行</button>
      <button disabled={busy} onClick={()=>setPendingEgress(null)}>取消本次外发</button>
    </section>:null}
    <label>查看核验版本 <input type="number" min="1" max={document.version} value={version} onChange={event=>setVersion(event.target.value)}/></label>
    <button disabled={busy||controlBusy} onClick={()=>{
      const target=Number(version);
      if(Number.isInteger(target)&&target>0&&target<=document.version) {
        setMessage("");
        void read(target).catch(error=>{setFailure({label:"版本核验读取错误",origin:error});setMessage("该版本记录未读取，当前文档未改变。");});
      }
    }}>读取版本记录</button>
    {incomplete?<p>请读完本版记录，核对撤回状态后再操作。</p>:null}
    {result && "next_offset" in result && typeof result.next_offset==="number" ? <button disabled={busy||controlBusy} onClick={()=>void read(result.version,Number(result.next_offset)).catch(error=>{setFailure({label:"核验分页读取错误",origin:error});setMessage("下一页记录未读取，请重试。");})}>读取下一页核验记录</button> : null}
    {result?.historical?<p>正在查看旧版本 {result.version}，当前正文仍为版本 {document.version}。</p>:null}
    <label><input type="checkbox" checked={localOnly} disabled={busy} aria-describedby={requestScopeId} onChange={event=>setLocalOnly(event.target.checked)}/>本次申请仅本地，禁止联网</label>
    <p id={requestScopeId}>{localOnly
      ?"仅对新申请生效，保存后不能改为联网。"
      :"申请不会发送材料，联网前需另行确认。"}</p>
    {(["recognition_fidelity","professional_basis"] as const).map(dimension=><section key={dimension} aria-label={dimension==="recognition_fidelity"?"识别忠实度":"专业依据"}>
      <h5>{dimension==="recognition_fidelity"?"识别忠实度":"专业依据"}</h5>
      {result ? result.checks.filter(item=>item.dimension===dimension).length ? result.checks.filter(item=>item.dimension===dimension).map(item=>{
        const control=item.event_kind==="egress_control";
        const request=item.provider_mode==="cloud"&&!control&&item.status==="pending"&&!item.attempt_id&&!item.request_check_id;
        const status=states[requestKey(item)];
        return <div key={item.check_id}>
        {control?<><p>{isWithdrawal(item)?"已撤回外发申请，已发出的材料无法收回。":"撤回记录待核对。"}</p>
          <RawReceiptButton label="外发撤回记录" payload={item}/></>
          :request&&status?<p>{status==="confirmed"?"该申请已撤回；重新联网需要新申请及重新确认。":status==="acknowledged"?"已收到撤回回执，状态待读回。已发出的材料无法收回。":"撤回结果待核对，请重新读取版本记录。"}</p>
          :request&&incomplete?<p>原记录为等待核验，撤回状态待核对。</p>
          :request&&item.local_only===true?null
          :<p>{item.status==="passed"?"旧版通过标记（未细分核验维度）":labels[item.status]} · {item.provider_mode==="manual"?"手动记录":item.execution_verified&&item.execution_state==="executed"?"云端任务已执行":item.execution_state==="running"?"任务执行中":item.execution_state==="failed"?"任务执行失败":"云端尚未执行"}</p>}
        {!control&&item.reason&&!(request&&status)&&!(item.local_only===true&&item.reason==="worker_not_configured")?<p>{item.reason==="worker_not_configured"?"该申请记录创建时引擎未配置；不代表当前配置状态，尚未执行。":item.reason==="egress_withdrawn"?"申请已撤回，已发出的材料无法收回。":item.reason}</p>:null}{item.basis?<p>依据：{String(item.basis)}</p>:null}
        {item.search_query?<p>{item.local_only===true?"本地保存的查询词":"本次独立公开查询"}：{item.search_query}</p>:null}
        {item.local_only===true&&item.event_kind!=="egress_control"?<p>本次申请仅限本地；禁止云端执行和联网检索。</p>:null}
        {(item.egress_plan as {scope?:unknown}|undefined)?.scope==="selected_text"?<details><summary>核验范围：仅限所选片段，不代表全文</summary><pre>{String((item.egress_plan as {document_text?:{text?:unknown}}).document_text?.text??"")}</pre></details>:null}
        {item.egress_plan?<RawReceiptButton label="本次外发范围与计划" payload={{plan:item.egress_plan,sha256:item.egress_sha256}}/>:null}
        {mayExecute(item)?<button disabled={busy||controlBusy||item.version!==document.version||item.content_sha256!==document.content_sha256} onClick={()=>void execute(item)}>{typeof item.attempt_id==="string"?"明确重试执行核验":"明确执行核验"}</button>:null}
        {request&&!status&&!incomplete?<button disabled={controlBusy} onClick={()=>void withdraw(item)}>撤回此申请</button>:null}
        {item.execution_state==="failed"&&item.reported_status?<p>模型报告：{labels[String(item.reported_status)]??String(item.reported_status)}；任务失败，未验证执行成功。</p>:null}
        {item.engine_receipt?<p>供应商用量：{usageLabel(item.engine_receipt)}；费用：未知。</p>:null}
        {item.execution_verified&&item.execution_state==="executed"&&item.engine_receipt?<RawReceiptButton label="实际引擎与检索回执" payload={{engine:item.engine_receipt,retrieval:item.retrieval_receipts}} />:null}
        {typeof item.raw_response==="string"&&item.raw_response.length>0?<details><summary>查看模型原始响应</summary><pre>{item.raw_response}</pre></details>:null}
        {item.execution_state==="failed"&&item.engine_receipt?<RawReceiptButton label="失败执行回执" payload={item.engine_receipt} />:null}
        {item.reason==="not_configured"?<p>执行尝试失败：核验引擎未配置，没有云端调用。</p>:null}
        <button disabled={!rationale.trim()} onClick={()=>{onRevisionBasis({rationale:rationale.trim(),reference_version:item.version,check_id:item.check_id,...(item.position&&typeof item.position==="object"&&!Array.isArray(item.position)?{position:item.position}: {})});setMessage("修订理由已选定，将随下一次正文保存记录。");}}>用于下一次修订</button>
      </div>;}):<p>{incomplete?"本页暂无该项记录。":"该版本尚无核验记录。"}</p>:<p>核验状态尚未读取。</p>}
      <button disabled={busy} aria-describedby={requestScopeId} onClick={()=>void record(dimension,"cloud")}>
        {localOnly?"记录":"申请"}{dimension==="recognition_fidelity"?"识别":"专业"}{localOnly?"核验申请（仅本地）":"云端核验"}
      </button>
      <details><summary>手动记录{dimension==="recognition_fidelity"?"识别":"专业"}核验</summary>
        <label>核验结论 <select value={statuses[dimension]} onChange={event=>setStatuses(previous=>({...previous,[dimension]:event.target.value}))}>{["uncertain","original_unclear","conflicting","failed",...(dimension==="recognition_fidelity"?["faithful","mismatch"]:["supported","refuted"])].map(item=><option key={item} value={item}>{labels[item]}</option>)}</select></label>
        <button disabled={busy} onClick={()=>void record(dimension,"manual")}>明确提交手动核验记录</button>
      </details>
    </section>)}
    <details><summary>补充核验位置与依据</summary>
      <label>独立公开查询 <input value={searchQuery} maxLength={1000} onChange={event=>setSearchQuery(event.target.value)}/></label>
      <label>专业核验正文片段（留空使用全文） <textarea value={selectedText} onChange={event=>{setSelectedText(event.target.value);setPendingEgress(null);}}/></label>
      <p>片段必须逐字来自当前保存正文；识别忠实度仍使用原件与完整识别结果。</p>
      <p>{localOnly?"新申请只保存查询词，不联网。":"专业核验需填写公开查询词，识别核验可留空。填写疑点位置不会缩小发送范围。"}</p>
      <label>疑点位置 <input value={position} onChange={event=>setPosition(event.target.value)}/></label>
      <label>核验说明 <textarea value={reason} onChange={event=>setReason(event.target.value)}/></label>
      <label>参考依据 <textarea value={basis} onChange={event=>setBasis(event.target.value)}/></label>
      <label>已有识别任务 <input value={job} onChange={event=>setJob(event.target.value)}/></label>
      <label>已有结果指纹 <input value={hash} onChange={event=>setHash(event.target.value)}/></label>
    </details>
    <label>下一次修订理由 <textarea value={rationale} onChange={event=>setRationale(event.target.value)}/></label>
    {document.revision_basis?<RawReceiptButton label="本版本修订依据" payload={document.revision_basis} />:null}
    {message?<p role="status">{message}</p>:null}
    {failure&&<RawReceiptButton label={failure.label} payload={failure.origin}/>}
  </section>;
}
