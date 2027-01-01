import { documentDisplayTitle } from "../presentation/documentDisplayTitle";
import { useEffect, useState } from "react";
import { coreCommand } from "../api/core";
import type { DocumentDto } from "../api/generated/core-contract";
import { JOURNEY_NAMESPACE, journeyIdentity, parseJourney, snapshot, validSnapshot } from "../presentation/deepTutorJourney";
import { pinnedDocument } from "../presentation/exchangeProof";
import { DeepTutorLearningPanel } from "./DeepTutorLearningPanel";

type Identity = { workspace_id:string;restore_epoch:string };
function attributes(doc:DocumentDto) {
  return (doc.editor_json as {attrs?:Record<string,unknown>}|null)?.attrs;
}
export function isStudyRecord(doc:DocumentDto|null) {
  return !!doc && Object.prototype.hasOwnProperty.call(attributes(doc)??{},JOURNEY_NAMESPACE);
}

export async function savedLearningGoal(material:DocumentDto, scope:Identity) {
  const pin=snapshot(material);
  const {document_id}=await journeyIdentity(pin,scope);
  const record=await coreCommand<DocumentDto>("document_get",{document_id});
  const data=parseJourney(record,pin);
  if(record.document_id!==document_id||data.workspace_id!==scope.workspace_id||data.restore_epoch!==scope.restore_epoch)
    throw new Error("学习目标与材料不匹配");
  return data.purpose;
}

type Read={doc:DocumentDto;purpose:string;status:"current"|"historical"|"unavailable"};
export async function readStudyRecord(record:DocumentDto,scope:Identity):Promise<Read>{
  const raw=attributes(record)?.[JOURNEY_NAMESPACE] as {material?:unknown}|undefined;
  const pin=raw?.material;
  if(!validSnapshot(pin)||pin.document_id===record.document_id)throw new Error("材料身份无法核对");
  const doc=pinnedDocument(await coreCommand<DocumentDto>("document_version",{document_id:pin.document_id,version:pin.version}),pin.document_id);
  if(doc.version!==pin.version||doc.content_sha256!==pin.content_sha256||isStudyRecord(doc))throw new Error("材料版本不一致");
  const identity=snapshot(doc);
  const value=parseJourney(record,identity);
  if(value.workspace_id!==scope.workspace_id||value.restore_epoch!==scope.restore_epoch||
      (await journeyIdentity(identity,scope)).document_id!==record.document_id)throw new Error("学习记录不属于当前工作区");
  let status:Read["status"]="unavailable";
  try {
    const current=pinnedDocument(await coreCommand<DocumentDto>("document_get",{document_id:pin.document_id}),pin.document_id);
    if(current.version>doc.version)status="historical";
    if(current.version===doc.version&&current.content_sha256===doc.content_sha256)status="current";
  } catch { /* The fixed version may still be read. */ }
  return {doc,purpose:value.purpose,status};
}

export function StudyRecordReader({record,scope,onDirtyChange,readOnly,classroom,hidden,navigation}:{navigation?:React.ReactNode;hidden?:boolean;classroom?:(material:DocumentDto)=>React.ReactNode;record:DocumentDto;scope?:Identity;onDirtyChange:(dirty:boolean)=>void;readOnly:boolean}){
  const [read,setRead]=useState<Read|null>();
  const [retry,refresh]=useState(0);
  const workspace_id=scope?.workspace_id,restore_epoch=scope?.restore_epoch;
  useEffect(()=>{
    let live=true;
    setRead(undefined);
    if(workspace_id&&restore_epoch)void readStudyRecord(record,{workspace_id,restore_epoch})
      .then(result=>{if(live)setRead(result);},()=>{if(live)setRead(null);});
    return ()=>{live=false;};
  },[record,workspace_id,restore_epoch,retry]);
  return <section hidden={hidden} className="stitch-reader-page study-resume" aria-label="继续学习记录">
    {navigation}
    <h2>学习记录 · 第 {record.version} 版</h2>
    {!scope||read===null?<p role="alert">无法核对学习记录和原材料的固定版本。记录已保留。<button onClick={()=>refresh(n=>n+1)}>重新核对</button></p>
      :!read?<p role="status">正在找回学习材料…</p>:<>
        <h3>{documentDisplayTitle(read.doc.title)} · 第 {read.doc.version} 版</h3>
        <p>学习目标　{read.purpose||"尚未填写"}</p>
        <details><summary>查看当时的材料</summary><pre>{read.doc.text_projection}</pre></details>
        {!readOnly&&read.status==="current"&&classroom?.(read.doc)}
        {!readOnly&&<DeepTutorLearningPanel document={read.doc} materialStatus={read.status} onDirtyChange={onDirtyChange}/>}
      </>}
  </section>;
}
