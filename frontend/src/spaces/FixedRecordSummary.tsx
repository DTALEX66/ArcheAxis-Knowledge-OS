import { useEffect, useState } from "react";
import { pinKey, previewResource, sameScope, type ResourceDetail } from "../api/personalResources";
import { AaosButton, AaosDialog } from "../design-system/AaosPrimitives";
import { resourceLanding, type RecordSummaryRequest } from "../presentation/personalAssetVisit";
import { useOptionalCoreWorkingState } from "../presentation/useCoreWorkingState";
import { dateText, grantLabel, itemTitle, scopeLabel, stateLabel } from "./resourceLabels";

const labels = {
  experiment: ["实验记录摘要", "核对保存的实验定义或结果。查看不会重新计算。"],
  activity: ["练习记录", "只显示这次练习的提交次数和材料版本。"],
  authorization: ["授权记录", "显示核对时的使用范围。查看不会调用模型或授予权限。"],
} as const;

// Use the Core's bounded projection. A raw document could include answer keys,
// authorization bases, or provider data that the resource view must not show.
function RecordBody({ data }: { data: ResourceDetail }) {
  const { item } = data;
  const references=data.related.filter(row=>row.relation==="reference" &&
    item.relations.some(pin=>pinKey(pin)===pinKey(row.pin)));
  const isGrant=item.category==="authorization";
  const isExperiment=item.category==="experiment";
  const revision=item.version===null ? (isExperiment ? "已保存定义" : "练习活动") :
    (isExperiment ? "实验结果" : "授权记录")+" · 第 "+item.version+" 版";
  return <section aria-label="已核对的记录">
    <h3>{itemTitle(item)}</h3>
    <p className="record-subtitle">{revision} · {dateText(item.updated_at)}</p>
    <dl>
      {isGrant ? <>
        <div><dt>授权类型</dt><dd>{item.summary}</dd></div>
        <div><dt>核对时状态</dt><dd>{grantLabel(item.ai_status)}</dd></div>
        <div><dt>用途</dt><dd>{item.ai_scope ? scopeLabel(item.ai_scope) : "未提供有效的使用范围"}</dd></div>
      </> : <div><dt>{isExperiment ? "已保存内容" : "提交情况"}</dt>
        <dd>{(isExperiment && item.detail) || item.summary}</dd></div>}
      {item.category==="activity" && <div><dt>练习材料</dt><dd>{stateLabel(item.status)}</dd></div>}
      {!isExperiment && <div><dt>{isGrant ? "关联对象" : "材料版本"}</dt><dd>
        {references.length ? references.map(row=><p key={pinKey(row.pin)}>{itemTitle(row)}
          {row.version!==null && " · 第 "+row.version+" 版"}</p>) : "没有可核对的关联对象"}
      </dd></div>}
    </dl>
    {isExperiment && <p className="record-caption">这里只显示已保存的摘要和备注，未读取完整轨迹或检查点明细。</p>}
    <details>
      <summary>核对标识与固定版本</summary>
      <p>记录标识 <code>{item.pin.id}</code></p>
      <p>固定版本 <code>{item.pin.revision}</code></p>
    </details>
  </section>;
}

export function FixedRecordSummary({ request, onReturn }: {request: RecordSummaryRequest; onReturn: ()=>void}) {
  const working=useOptionalCoreWorkingState();
  const scope=request.basis;
  const allowed=!!scope && !!working?.server && sameScope(scope,working.server) &&
    !working.server.recovery_requires_confirmation && ["ready","unsaved","saving"].includes(working.status);
  const [attempt, setAttempt]=useState(0);
  const [result,setResult]=useState<{request:RecordSummaryRequest;attempt:number;data?:ResourceDetail}>();
  const [title,description]=labels[request.category];
  useEffect(()=>{
    let live=true;
    if (!allowed || !scope) {setResult(undefined);return;}
    previewResource(scope,request.pin).then(data=>{
      const checked=resourceLanding(data.item);
      if (checked?.kind!=="record-summary" || checked.category!==request.category || checked.page!==request.page)
        throw new Error("Fixed record changed");
      if (live) setResult({request,attempt,data});
    }).catch(()=>{if (live) setResult({request,attempt});});
    return ()=>{live=false;};
  },[allowed,request,scope,attempt]);
  const waiting=allowed && (result?.request!==request || result.attempt!==attempt);
  return <AaosDialog open material="floating" title={title} description={description} brief
    contentClassName="fixed-record-summary" onOpenChange={open=>{if(!open)onReturn();}}>
    {!allowed ? <p role="alert">工作区已变化或暂时不可用，请返回我的资源重新选择。</p>
      : waiting ? <p role="status">正在核对这条记录和固定版本…</p>
      : result?.data ? <RecordBody data={result.data}/>
      : <p role="alert">未能核对所选记录的版本或读取权限。请返回我的资源查看原有预览。</p>}
    <div className="record-actions">
      <AaosButton variant="secondary" onClick={onReturn}>返回我的资源</AaosButton>
      {allowed && <AaosButton variant="secondary" disabled={waiting} onClick={()=>setAttempt(value=>value+1)}>重新核对</AaosButton>}
    </div>
  </AaosDialog>;
}
