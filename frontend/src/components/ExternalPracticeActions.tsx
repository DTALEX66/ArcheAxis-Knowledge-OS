import { useState } from "react";
import type { RecordView } from "../api/generated/teaching-contract";
import { practiceActions,type PracticeAction } from "../presentation/externalPractice";

/** Prepares ordinary human-authored records, never executes a tutorial or claims progress. */
export function ExternalPracticeActions({items,disabled,onPrepare}:{items:RecordView[];disabled:boolean;onPrepare:(action:PracticeAction,basis:RecordView|null)=>void}) {
  const [action,setAction]=useState<PracticeAction>("requirement"),[basis,setBasis]=useState("");
  const entry=practiceActions[action],parents:readonly string[]=entry.parents;
  const eligible=items.filter(item=>!item.withdrawn&&parents.includes(item.record.kind));
  const chosen=eligible.find(item=>item.record.record_id===basis)??null;
  return <details aria-label="外部实践计划与文字记录" className="stitch-teaching-card stitch-practice-disclosure">
    <summary>外部实践计划与文字记录</summary><div className="stitch-practice-body">
    <p>此处是可选的结构化实践流程，需要固定依据。只想随手记录个人经验、灵感或试错过程，可在资料库直接新建笔记，不必绑定知识、课程或先完成任何教学步骤。自报进度和人工反馈不计分，不能证明已掌握。</p>
    <label>实践操作<select disabled={disabled} value={action} onChange={event=>{setAction(event.target.value as PracticeAction);setBasis("");}}>{Object.entries(practiceActions).map(([key,value])=><option key={key} value={key}>{value.label}</option>)}</select></label>
    {parents.length?<label>实践依据记录<select disabled={disabled} value={chosen?.record.record_id??""} onChange={event=>setBasis(event.target.value)}><option value="">选择已保存的固定记录</option>{eligible.map(item=><option key={item.record.record_id} value={item.record.record_id}>{item.record.purpose} · {item.record.record_id}</option>)}</select></label>:null}
    {chosen?<p>将绑定记录 {chosen.record.record_id} 与知识版本 {chosen.record.knowledge_version}，后续修订不改绑。</p>:null}
    <button type="button" disabled={disabled||!!parents.length&&!chosen} onClick={()=>onPrepare(action,chosen)}>准备实践文字草稿</button>
    <p>链接仅作记录，不打开或执行外部材料。</p>
    </div>
  </details>;
}
