import { readStudyRecord, savedLearningGoal } from "../components/StudyRecordReader";
import { webcrypto } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { beginDiagnosticObservation, recordDiagnosticFailure, resetDiagnostics, useDiagnosticState, useDiagnostics } from "../presentation/diagnostics";
import { ApiError } from "../api/client";
import type { DocumentDto } from "../api/generated/core-contract";
const mock = vi.hoisted(() => ({ call:vi.fn(), working:null as any }));
vi.mock("../api/core",()=>({coreCommand:mock.call}));
vi.mock("../presentation/useCoreWorkingState",()=>({useOptionalCoreWorkingState:()=>mock.working}));
import { DeepTutorLearningPanel } from "../components/DeepTutorLearningPanel";
import { LearningDocumentDialog } from "../spaces/LearningDocumentDialog";
import { DeepTutorJourneySession, journeyEditor, journeyIdentity, snapshot } from "../presentation/deepTutorJourney";
import { sha256 } from "../presentation/exchangeProof";

const json=<T,>(value:T):T=>JSON.parse(JSON.stringify(value));
const material:DocumentDto={document_id:"doc_material",version:1,content_sha256:"a".repeat(64),source_id:null,source_revision:null,title:"测试材料",editor_json:{type:"doc",content:[]},text_projection:"材料",blocks:[]};
const scope={workspace_id:"workspace_test",restore_epoch:"epoch_test"};
const guideSource={source_id:"src_practice_guide",source_revision:"169eaccb329eabc3b56381a6db3036186603028f163abb0cf65a33ebcf1c3090",original_name:"PRACTICE-guide-example.json",imported_at:"2026-12-02T00:00:00Z"};
const guideQuestion={question:"哪些是质数？",question_type:"multi_choice",options:{A:"2",B:"3",C:"4"}};
const hash=(value:string)=>sha256(new TextEncoder().encode(value));
const requestHash=(body:Record<string,unknown>)=>hash(JSON.stringify(body,(_key,value)=>value&&typeof value==="object"&&!Array.isArray(value)?Object.fromEntries(Object.entries(value).sort(([a],[b])=>a<b?-1:a>b?1:0)):value));
let documents:Map<string,DocumentDto>, events:string[], activities:Map<string,any>, attempts:Map<string,any>;
let generationUnknown=false;
let candidateOptions:any={A:"一",B:"二",C:"三",D:"四"};
function doc(id:string,editor:unknown,version=1):DocumentDto{return {...material,document_id:id,version,editor_json:json(editor),content_sha256:String(version%10).repeat(64)};}
async function transport(operation:string,payload:any={}) {
  payload=json(payload);events.push(operation);const body=payload.body;
  if(operation==="sources_list")return {sources:[{...guideSource,sha256:guideSource.source_revision},{...guideSource,source_id:"other",original_name:"unrelated.pdf"}]};
  if(operation==="document_version")return transport("document_get",{document_id:payload.document_id});
  if(operation==="document_get") {const result=documents.get(payload.document_id);if(!result)throw new ApiError(404,"missing");return json(result);}
  if(operation==="document_create"||operation==="document_draft") {
    const id=operation==="document_create"?`doc_req_${await hash(body.create_request_id)}`:payload.document_id;
    const old=documents.get(id);if(operation==="document_draft"&&old?.version!==body.expected_version)throw new ApiError(409,"conflict");
    const result=doc(id,body.editor_json,(old?.version??0)+1);documents.set(id,result);return json(result);
  }
  if(operation==="learning_deeptutor_question_turn") {
    const id=`doc_req_${await hash(`deeptutor_question_turn_${await hash(body.create_request_id)}`)}`;
    const result=doc(id,{type:"doc",content:[],attrs:{archeaxis_deeptutor_question_turn_candidate:{schema:"archeaxis.deeptutor-question-turn-document/v1",create_request_id:body.create_request_id,generation_request_sha256:await requestHash(body),request_frame:body,material:body.material,question:{question_id:"q1",question:"材料中的结论？",question_type:"choice",options:candidateOptions}}}});documents.set(id,result);
    if(generationUnknown)throw new ApiError(503,"response lost");return {document:json(result)};
  }
  if(operation==="learning_deeptutor_question_accept") {
    const id=`doc_req_${await hash(`deeptutor_question_accept_${await hash(body.create_request_id)}`)}`;
    const result=doc(id,{type:"doc",content:[],attrs:{archeaxis_deeptutor_question_acceptance:{create_request_id:body.create_request_id,request_sha256:await requestHash(body),accepted_from:{candidate:body.candidate}},archeaxis_deeptutor_question:{question:{question_id:"q1",question:"材料中的结论？",question_type:"choice",options:{A:"一",B:"二",C:"三",D:"四"},correct_answer:body.correct_answer}}}});documents.set(id,result);return {document:json(result)};
  }
  if(operation==="learning_deeptutor_practice_import") {
    const id=`doc_req_${await hash(body.create_request_id)}`;
    const result={...doc(id,{type:"doc",content:[],attrs:{private_answer:"A,B"}}),source_id:body.source_id,source_revision:body.source_sha256,title:body.title};
    documents.set(id,result);
    importedQuestion={...guideQuestion,question_id:body.question_id};
    return {schema:"archeaxis.deeptutor-practice-import-result/v1",question_document:snapshot(result),provider_execution:"NOT_INVOKED",question_view:{question_version:"sha256:"+"b".repeat(64)}};
  }
  if(operation==="learning_deeptutor_question_view"){
    if(body.review_attempt){
      const selected=body.review_attempt;
      const row=attempts.get(selected.attempt_id);
      const activity=activities.get(selected.activity_id);
      if(row?.state!=="submitted"||row.activity_id!==selected.activity_id||row.client_event_id!==selected.client_event_id)
        throw new ApiError(404,"missing submitted review");
      expect(body.question_document).toEqual(row.grade_evidence.question_document);
      return {schema:"archeaxis.deeptutor-question-review/v1",question_document:body.question_document,source_material:activity.material,
        ...activity.question,review_attempt:selected,reference_answer:"A,B",explanation:"固定解析：2 和 3 都是质数。",independent_mastery:"not_established"};
    }
    return {schema:"archeaxis.deeptutor-question-view/v1",question_document:body.question_document,source_material:snapshot(material),question_version:"sha256:"+"b".repeat(64),independent_mastery:"not_established",question_document_origin:"unverified",question:importedQuestion??{question_id:"q1",question:"材料中的结论？",question_type:"choice",options:{A:"一",B:"二",C:"三",D:"四"}}};
  }
  if(operation==="learning_provider_activity_create"){activities.set(body.activity_id,body);return body;}
  if(operation==="learning_provider_activity_get")return {schema:"archeaxis.provider-learning-history/v1",activity:activities.get(payload.activity_id),attempts:[...attempts.values()].filter(row=>row.activity_id===payload.activity_id),next_cursor:null};
  if(operation==="learning_provider_attempt_start"){attempts.set(body.attempt_id,{activity_id:payload.activity_id,attempt_id:body.attempt_id,state:"pending"});return {};}
  if(operation==="learning_deeptutor_practice_grade"){
    const {client_event_id,answer,question_document}=body.request;
    attempts.set(body.attempt_id,{activity_id:body.activity_id,attempt_id:body.attempt_id,state:"submitted",client_event_id,
      result:{client_event_id,answer,provider_correct:true},grade_evidence:{question_document},grade_disposition:{state:"COMPLETED"}});
    return {};
  }
  if(operation==="learning_deeptutor_teaching_feedback") {
    const id=`doc_req_${await hash(`deeptutor_teaching_feedback_${await hash(body.create_request_id)}`)}`;
    const frame={schema:"archeaxis.deeptutor-teaching-feedback/v1",request_id:body.create_request_id,session_id:body.session_id,turn_id:body.turn_id,profile:{},current_message:body.current_message,objective_ids:body.objective_ids,focus_objective_id:body.focus_objective_id,updates:body.updates,include_history:body.include_history};
    const result=doc(id,{type:"doc",content:[],attrs:{archeaxis_deeptutor_teaching_feedback_candidate:{schema:"archeaxis.deeptutor-teaching-feedback-document/v1",create_request_id:body.create_request_id,session_id:body.session_id,generation_request_sha256:await requestHash(body),request_frame:JSON.stringify(frame)+"\n",profile_source:body.profile,guidance:{teaching_observations:{practice_objective:{text:body.current_message}}}}}});documents.set(id,result);return {document:json(result)};
  }
  throw new Error("Unexpected operation "+operation);
}
let importedQuestion:(typeof guideQuestion&{question_id:string})|null=null;
beforeEach(()=>{
  vi.stubGlobal("crypto",webcrypto);documents=new Map([[material.document_id,json(material)]]);events=[];activities=new Map();attempts=new Map();generationUnknown=false;candidateOptions={A:"一",B:"二",C:"三",D:"四"};mock.call.mockReset().mockImplementation(transport);
  importedQuestion=null;
  mock.working={server:{...scope,schema:"archeaxis.ui-working-state/v1",recovery_requires_confirmation:false,state:{unrelatedDraft:"private"}},status:"ready",state:{drafts:{}},session:{getSnapshot:()=>mock.working,rememberDraft:vi.fn((id,editor,base)=>{mock.working.state.drafts[id]={base_version:base,editor_json:json(editor)};}),flush:vi.fn().mockResolvedValue(undefined),clearSaved:vi.fn().mockImplementation(async(id:string,sent:any,version:number)=>{
    const saved=documents.get(id)!;
    if(version!==sent.base_version+1||JSON.stringify(saved.editor_json)!==JSON.stringify(sent.editor_json))throw new Error("draft save proof mismatch");
    delete mock.working.state.drafts[id];return true;
  })}};
});
async function journal(){const session=new DeepTutorJourneySession(snapshot(material),scope,mock.call);await session.load();await session.save();return session;}

describe("new material teaching UI recovery boundaries",()=>{
  it("P23 reads the imported question only through the redacted projection without review, grading or grants",async()=>{
    const saved=await journal();
    await saved.act("import_practice","",{source_id:guideSource.source_id,sha256:guideSource.source_revision,format:"json",row:1});
    const pin=saved.value.question!,row=documents.get(pin.document_id)!;
    const request={kind:"document" as const,page:"06",category:"question",row};
    let changed=true;
    mock.call.mockClear().mockImplementation(async(op,payload)=>{
      const view=await transport(op,payload);
      return {...view,question_status:"current",source_snapshot_status:"current",provider_executed:false,
        authorization_effect:"none",question_document:changed?snapshot(material):pin};
    });
    const onReturn=vi.fn(),panel=render(<LearningDocumentDialog request={request} onReturn={onReturn}/>);
    expect(await screen.findByRole("alert")).toHaveTextContent("无法核对所选练习题");
    expect(screen.queryByText(guideQuestion.question)).toBeNull();
    changed=false;
    fireEvent.click(screen.getByRole("button",{name:"重新核对"}));
    const detail=await screen.findByRole("article",{name:"固定题目"});
    expect(detail).toHaveTextContent(guideQuestion.question);
    expect(detail).toHaveTextContent(/A\s*2/);
    expect(detail).not.toHaveTextContent(/private_answer|A,B|参考答案|解析/);
    expect(mock.call.mock.calls).toEqual([pin,pin].map(question_document=>["learning_deeptutor_question_view",{body:{question_document}}]));
    mock.working.server.restore_epoch="restored";
    panel.rerender(<LearningDocumentDialog request={request} onReturn={onReturn}/>);
    expect(screen.queryByText(guideQuestion.question)).toBeNull();
    expect(mock.call).toHaveBeenCalledTimes(2);
  });
  it("binds confirmed feedback to the selected existing item and opens that pinned review on request",async()=>{
    const relatedMaterial={...material,editor_json:{type:"doc",content:[],attrs:{archeaxis_relations:{
      schema:"archeaxis.relations/v1",relations:[{id:"material_review",kind:"related",target:{kind:"knowledge",knowledge_id:"knowledge_existing"}}],
    }}}};
    documents.set(material.document_id,relatedMaterial);
    const saved=await journal();
    saved.value.purpose="核对这份资料对应的原有证据。";
    await saved.act("import_practice","",{source_id:guideSource.source_id,sha256:guideSource.source_revision,format:"json",row:1});
    await saved.act("material_grant","明确授权材料用于练习");
    await saved.act("question_grant","明确授权导入题目用于评分");
    await saved.act("activity");
    await saved.act("start");
    saved.value.answer="A,B";
    await saved.act("grade");
    const item={item_key:"existing_review",display_title:"既有证据复习",next_review:null};
    const assessment={item_key:item.item_key,assessment_id:"assessment_existing",knowledge_id:"knowledge_existing",
      knowledge_version:"knowledge_existing",source_id:null,anchor_id:null,question:"此前保存的复习题？",content:"此前保存的参考正文"};
    let currentKnowledge=true;
    mock.call.mockImplementation(async(operation,payload:any={})=>{
      if(operation==="ui_state_read"){events.push(operation);return mock.working.server;}
      if(operation==="learning_items"){events.push(operation);return {count:2,items:[item,{item_key:"other_review",display_title:"另一个既有条目",next_review:null}]};}
      if(operation==="assessment_get"){events.push(operation);expect(payload.item_key).toBe(item.item_key);return assessment;}
      if(operation==="knowledge_get"){events.push(operation);expect(payload.id).toBe(assessment.knowledge_id);return {knowledge_id:assessment.knowledge_id,status:"accepted",source_id:null,anchor_id:null};}
      if(operation==="knowledge_qualification"){
        events.push(operation);
        expect(payload.id).toBe(assessment.knowledge_id);
        return {knowledge_id:assessment.knowledge_id,active:currentKnowledge,status:"accepted",currentness:currentKnowledge?"current":"superseded"};
      }
      if(operation==="learning_state"){events.push(operation);expect(payload.item_key).toBe(item.item_key);return {item_key:item.item_key,learner:{assessment},machine:{status:"not_recorded"}};}
      if(operation==="learning_history"){events.push(operation);expect(payload.item_key).toBe(item.item_key);return {events:[]};}
      return transport(operation,payload);
    });

    const first=render(<DeepTutorLearningPanel document={relatedMaterial}/>);
    await waitFor(()=>expect(screen.getByLabelText("本人的反馈与学习需要")).toBeEnabled());
    expect(screen.queryByRole("button",{name:"读取已有学习条目"})).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("本人的反馈与学习需要"),{target:{value:"下一次想核对原有证据。"}});
    fireEvent.click(screen.getByRole("button",{name:"保存反馈与教学策略"}));
    const list=await screen.findByRole("button",{name:"读取已有学习条目"});
    expect(events).not.toContain("learning_items");
    fireEvent.click(list);
    const selector=await screen.findByRole("combobox",{name:"已有学习条目"});
    expect(selector).toHaveValue("");
    expect(screen.getByRole("button",{name:"绑定反馈到所选条目"})).toBeDisabled();
    expect(events).not.toContain("assessment_get");
    fireEvent.change(selector,{target:{value:item.item_key}});
    fireEvent.click(screen.getByRole("button",{name:"绑定反馈到所选条目"}));
    const open=await screen.findByRole("button",{name:"打开已绑定的复习"});
    await waitFor(()=>expect(open).toBeEnabled());
    expect(screen.getByRole("button",{name:"绑定反馈到所选条目"})).toBeEnabled();
    expect(events).not.toContain("learning_state");
    fireEvent.click(open);
    expect(await screen.findByText(assessment.question)).toBeVisible();
    expect(events.filter(op=>op==="learning_deeptutor_practice_grade")).toHaveLength(1);
    expect(events).not.toContain("learning_review");

    first.unmount();
    currentKnowledge=false;
    render(<DeepTutorLearningPanel document={relatedMaterial}/>);
    const coldOpen=await screen.findByRole("button",{name:"打开已绑定的复习"});
    expect(events.filter(op=>op==="learning_state")).toHaveLength(1);
    fireEvent.click(coldOpen);
    expect(await screen.findByText("该知识版本已失效或无法核对，请重新选择固定复习目标。")).toBeVisible();
    expect(screen.queryByText(assessment.question)).not.toBeInTheDocument();
    expect(events.filter(op=>op==="learning_state")).toHaveLength(1);
    currentKnowledge=true;
    fireEvent.click(coldOpen);
    expect(await screen.findByText(assessment.question)).toBeVisible();
    expect(events.filter(op=>op==="learning_deeptutor_practice_grade")).toHaveLength(1);
    expect(events).not.toContain("learning_review");
  });

  it("recovers only the exact committed unscored grade without replaying it",async()=>{
    const saved=await journal();
    await saved.act("import_practice","",{source_id:guideSource.source_id,sha256:guideSource.source_revision,format:"json",row:1});
    if(!importedQuestion)throw new Error("expected imported question");
    importedQuestion={...importedQuestion,question:"请解释质数的定义。",question_type:"short_answer",options:{A:"",B:"",C:""}};
    await saved.act("material_grant","明确授权材料用于练习");
    await saved.act("question_grant","明确授权导入题目用于评分");
    await saved.act("activity");
    await saved.act("start");
    saved.value.answer="只有 1 和本身两个正因数。";
    mock.call.mockImplementation(async(op,payload)=>{
      const response=await transport(op,payload);
      if(op==="learning_deeptutor_practice_grade"){
        attempts.get(payload.body.attempt_id).result.provider_correct=null;
        throw new ApiError(502,"grade response lost");
      }
      return response;
    });
    await expect(saved.act("grade")).rejects.toThrow("grade response lost");
    const attemptId=saved.value.attempt_id;
    if(!attemptId)throw new Error("the graded journey has no attempt ID");
    const row=attempts.get(attemptId);
    const event=row.result.client_event_id;
    row.result.client_event_id="different_event";
    const first=render(<DeepTutorLearningPanel document={material}/>);
    const query=screen.getByRole("button",{name:"查询原请求与已保存记录"});
    await waitFor(()=>expect(query).toBeEnabled());
    fireEvent.click(query);
    await screen.findByRole("heading",{name:"原请求执行结果未知"});
    expect(screen.queryByText(/作答已保存，未评定正误/)).not.toBeInTheDocument();
    row.result.client_event_id=event;
    await waitFor(()=>expect(query).toBeEnabled());
    fireEvent.click(query);
    await screen.findByText(/作答已保存，未评定正误/);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await waitFor(()=>expect(screen.getByRole("button",{name:"保存学习草稿"})).toBeEnabled());
    first.unmount();
    render(<DeepTutorLearningPanel document={material}/>);
    await screen.findByText(/作答已保存，未评定正误/);
    expect(screen.getByRole("button",{name:"保存作答并评分"})).toBeDisabled();
    expect(events.filter(op=>op==="learning_deeptutor_practice_grade")).toHaveLength(1);
  });
  it("imports a pinned local donor question, recovers a lost receipt by readback and grades multiple selected answers",async()=>{
    mock.call.mockImplementation(async(op,payload)=>{
      if(op==="learning_deeptutor_practice_import"&&payload.body.source_row===2){
        const error=new ApiError(503,"题库格式或题目位置未通过校验。");
        error.deeptutorImportRejected=true;
        throw error;
      }
      const result=await transport(op,payload);
      if(op==="learning_deeptutor_practice_import")throw new ApiError(502,"import response lost");
      return result;
    });
    const first=render(<DeepTutorLearningPanel document={material}/>);
    await waitFor(()=>expect(screen.getByRole("button",{name:"保存学习草稿"})).toBeEnabled());
    fireEvent.click(screen.getByText("从本地题库选择练习"));
    fireEvent.click(screen.getByRole("button",{name:"浏览已导入的题库"}));
    const file=await screen.findByRole("option",{name:/PRACTICE-guide-example/});
    expect(screen.queryByRole("option",{name:/unrelated/})).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("题库原件"),{target:{value:(file as HTMLOptionElement).value}});
    fireEvent.change(screen.getByLabelText("题目位置"),{target:{value:"2"}});
    fireEvent.click(screen.getByRole("button",{name:"导入所选题目"}));
    await screen.findByText("题库格式或题目位置未通过校验。");
    fireEvent.change(screen.getByLabelText("题目位置"),{target:{value:"1"}});
    fireEvent.click(screen.getByRole("button",{name:"导入所选题目"}));
    const query=screen.getByRole("button",{name:"查询原请求与已保存记录"});
    await screen.findByRole("alert");
    await waitFor(()=>expect(query).toBeEnabled());
    const frozen=mock.call.mock.calls.filter(([op])=>op==="learning_deeptutor_practice_import").at(-1)?.[1].body;
    expect(frozen).toMatchObject({source_id:guideSource.source_id,source_sha256:guideSource.source_revision,source_row:1,source_format:"json",material_snapshot:snapshot(material)});
    fireEvent.click(query);
    await screen.findByRole("heading",{name:guideQuestion.question});
    expect(screen.queryByText("A,B")).not.toBeInTheDocument();
    expect(screen.queryByRole("button",{name:"生成一道题目候选"})).not.toBeInTheDocument();
    expect(mock.call.mock.calls.filter(([op])=>op==="learning_deeptutor_practice_import")).toHaveLength(2);
    await waitFor(()=>expect(screen.getByLabelText("允许使用此材料固定版本进行本地出题与练习")).toBeEnabled());
    first.unmount();
    render(<DeepTutorLearningPanel document={material}/>);
    await screen.findByRole("heading",{name:guideQuestion.question});
    fireEvent.click(screen.getByLabelText("允许使用此材料固定版本进行本地出题与练习"));
    fireEvent.click(screen.getByRole("button",{name:"保存材料授权"}));
    const grant=screen.getByLabelText("允许使用此导入题目固定版本进行本地评分");
    await waitFor(()=>expect(grant).toBeEnabled());
    fireEvent.click(grant);
    fireEvent.click(screen.getByRole("button",{name:"保存题目授权"}));
    const create=screen.getByRole("button",{name:"建立本次材料练习"});
    await waitFor(()=>expect(create).toBeEnabled());
    fireEvent.click(create);
    const start=await screen.findByRole("button",{name:"开始本次作答"});
    await waitFor(()=>expect(start).toBeEnabled());
    fireEvent.click(start);
    const answer=await screen.findByRole("checkbox",{name:"A · 2"});
    await waitFor(()=>expect(answer).toBeEnabled());
    fireEvent.click(screen.getByRole("checkbox",{name:"B · 3"}));
    fireEvent.click(answer);
    fireEvent.click(screen.getByRole("button",{name:"保存作答并评分"}));
    await screen.findByText(/与题库参考答案一致/);
    expect(mock.call.mock.calls.find(([op])=>op==="learning_deeptutor_practice_grade")?.[1].body.request.answer).toBe("A,B");
    expect(events).not.toContain("learning_deeptutor_question_turn");
  });
  it("reveals the fixed reference only after a submission and preserves both results through retry",async()=>{
    const seed=await journal();
    await seed.act("import_practice","",{source_id:guideSource.source_id,sha256:guideSource.source_revision,format:"json",row:1});
    await seed.act("material_grant","明确授权材料用于练习");
    await seed.act("question_grant","明确授权导入题目用于评分");
    await seed.act("activity");
    await seed.act("start");
    const firstAttempt=seed.value.attempt_id;
    const fixedQuestion=seed.value.question;
    const before=render(<DeepTutorLearningPanel document={material}/>);
    await waitFor(()=>expect(screen.getByRole("checkbox",{name:"C · 4"})).toBeEnabled());
    expect(screen.queryByRole("button",{name:"查看参考答案与解析"})).not.toBeInTheDocument();
    before.unmount();
    mock.call.mockImplementation(async(op,payload)=>{
      const response=await transport(op,payload);
      if(op==="learning_deeptutor_practice_grade" && payload.body.request.answer==="C") {
        attempts.get(payload.body.attempt_id).result.provider_correct=false;
      }
      return response;
    });
    seed.value.answer="C";
    await seed.act("grade");
    mock.call.mockImplementation(async(op,payload)=>{
      const response=await transport(op,payload);
      if(op==="learning_provider_attempt_start")throw new ApiError(502,"start response lost");
      return response;
    });
    const warm=render(<DeepTutorLearningPanel document={material}/>);
    const reveal=await screen.findByRole("button",{name:"查看参考答案与解析"});
    expect(screen.queryByRole("region",{name:"题库参考答案与解析"})).not.toBeInTheDocument();
    fireEvent.click(reveal);
    const reference=await screen.findByRole("region",{name:"题库参考答案与解析"});
    expect(reference).toHaveTextContent("A,B");
    expect(reference).toHaveTextContent("固定解析：2 和 3 都是质数。");
    warm.unmount();

    const reviewedCold=render(<DeepTutorLearningPanel document={material}/>);
    const coldReveal=await screen.findByRole("button",{name:"查看参考答案与解析"});
    expect(screen.queryByRole("region",{name:"题库参考答案与解析"})).not.toBeInTheDocument();
    fireEvent.click(coldReveal);
    expect(await screen.findByRole("region",{name:"题库参考答案与解析"})).toHaveTextContent("固定解析：2 和 3 都是质数。");
    const reviewCalls=mock.call.mock.calls.filter(([op,payload])=>op==="learning_deeptutor_question_view"&&payload.body.review_attempt);
    expect(reviewCalls).toHaveLength(2);
    expect(reviewCalls[0][1]).toEqual(reviewCalls[1][1]);
    expect(reviewCalls[0][1].body).toEqual({question_document:fixedQuestion,review_attempt:{
      activity_id:seed.value.activity?.activity_id,attempt_id:firstAttempt,client_event_id:attempts.get(firstAttempt!).client_event_id,
    }});
    const retry=await screen.findByRole("button",{name:"复练这道错题"});
    await waitFor(()=>expect(retry).toBeEnabled());
    expect(screen.getByRole("checkbox",{name:"C · 4"})).toBeChecked();
    fireEvent.click(retry);
    await screen.findByRole("alert");
    expect(screen.queryByRole("button",{name:"复练这道错题"})).not.toBeInTheDocument();
    reviewedCold.unmount();

    const resumed=render(<DeepTutorLearningPanel document={material}/>);
    const query=await screen.findByRole("button",{name:"查询原请求与已保存记录"});
    await waitFor(()=>expect(query).toBeEnabled());
    fireEvent.click(query);
    const previous=await screen.findByRole("region",{name:"同题复练记录"});
    expect(previous).toHaveTextContent("第 1 次作答：C，与题库参考答案不同");
    expect(previous).toHaveTextContent("当前为第 2 次作答。");
    expect(screen.queryByRole("region",{name:"题库参考答案与解析"})).not.toBeInTheDocument();
    expect(screen.queryByRole("button",{name:"查看参考答案与解析"})).not.toBeInTheDocument();
    expect(screen.getByRole("checkbox",{name:"C · 4"})).not.toBeChecked();
    const answerA=screen.getByRole("checkbox",{name:"A · 2"});
    await waitFor(()=>expect(answerA).toBeEnabled());
    fireEvent.click(screen.getByRole("checkbox",{name:"B · 3"}));
    fireEvent.click(answerA);
    fireEvent.click(screen.getByRole("button",{name:"保存作答并评分"}));
    await screen.findByText(/与题库参考答案一致/);
    await waitFor(()=>expect(screen.getByRole("button",{name:"保存学习草稿"})).toBeEnabled());
    resumed.unmount();

    const callsBeforeCold=events.length;
    render(<DeepTutorLearningPanel document={material}/>);
    const coldHistory=await screen.findByRole("region",{name:"同题复练记录"});
    expect(coldHistory).toHaveTextContent("第 1 次作答：C，与题库参考答案不同");
    const summary=screen.getByRole("status",{name:"本次作答结果"});
    expect(summary).toHaveTextContent("第 2 次作答 · 选了 A、B");
    expect(summary.compareDocumentPosition(screen.getByRole("article",{name:"题目内容"})) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText(/与题库参考答案一致/)).toHaveTextContent("这不表示独立掌握，未自动安排复习。");
    expect(screen.getByRole("checkbox",{name:"A · 2"})).toBeChecked();
    expect(screen.getByRole("checkbox",{name:"B · 3"})).toBeChecked();
    expect(screen.queryByRole("button",{name:"复练这道错题"})).not.toBeInTheDocument();
    expect(events.slice(callsBeforeCold)).not.toContain("learning_deeptutor_practice_grade");
    expect(events).not.toContain("learning_deeptutor_question_turn");
    expect(events.filter(op=>op==="learning_deeptutor_practice_import")).toHaveLength(1);
    const starts=mock.call.mock.calls.filter(([op])=>op==="learning_provider_attempt_start").map(([,p])=>p);
    const grades=mock.call.mock.calls.filter(([op])=>op==="learning_deeptutor_practice_grade").map(([,p])=>p.body);
    expect(starts).toHaveLength(2);
    expect(starts[0].body.attempt_id).toBe(firstAttempt);
    expect(starts[1].body.attempt_id).not.toBe(firstAttempt);
    expect(grades.map(g=>[g.activity_id,g.attempt_id,g.request.question_document,g.request.answer])).toEqual([
      [seed.value.activity?.activity_id,starts[0].body.attempt_id,fixedQuestion,"C"],
      [seed.value.activity?.activity_id,starts[1].body.attempt_id,fixedQuestion,"A,B"],
    ]);
    expect(grades[0].request.client_event_id).not.toBe(grades[1].request.client_event_id);
  });
  it("restores editable input without promoting a working draft into granted lifecycle state",async()=>{
    const saved=await journal();const fake={...saved.value,purpose:"恢复的输入",material_grant:snapshot(material),question:snapshot(material)};
    mock.working.state.drafts[saved.document!.document_id]={base_version:1,editor_json:journeyEditor(fake)};
    render(<DeepTutorLearningPanel document={material}/>);
    expect(await screen.findByDisplayValue("恢复的输入")).toBeInTheDocument();
    expect(screen.getByRole("button",{name:"保存材料授权"})).toBeInTheDocument();
    expect(screen.queryByText(/你已在复核中看过答案/)).not.toBeInTheDocument();
    expect(mock.call.mock.calls.filter(([op])=>op==="learning_deeptutor_question_view")).toHaveLength(0);
  });
  it("releases the visible busy state when the workspace identity changes during a save",async()=>{
    let complete!:(value:unknown)=>void;const view=render(<DeepTutorLearningPanel document={material}/>);
    await waitFor(()=>expect(screen.getByRole("button",{name:"保存学习草稿"})).toBeEnabled());
    mock.call.mockImplementation((op,payload)=>op==="document_create"?new Promise(resolve=>{complete=resolve;}):transport(op,payload));
    fireEvent.click(screen.getByRole("button",{name:"保存学习草稿"}));
    await waitFor(()=>expect(complete).toBeTypeOf("function"));
    mock.working={...mock.working,server:{...scope,workspace_id:"workspace_new",recovery_requires_confirmation:false}};
    view.rerender(<DeepTutorLearningPanel document={material}/>);
    await waitFor(()=>expect(screen.getByRole("button",{name:"保存学习草稿"})).toBeEnabled());
    await act(async()=>complete({}));
  });
  it("clears only an exact one-version draft before continuing lifecycle writes",async()=>{
    await journal();
    mock.working.session.clearSaved.mockImplementation(async(id:string,sent:any,version:number)=>{
      const saved=documents.get(id)!;
      if(version!==sent.base_version+1||JSON.stringify(saved.editor_json)!==JSON.stringify(sent.editor_json))throw new Error("draft save proof mismatch");
      delete mock.working.state.drafts[id];return true;
    });
    render(<DeepTutorLearningPanel document={material}/>);
    await waitFor(()=>expect(screen.getByLabelText("本次学习目标")).toBeEnabled());
    fireEvent.change(screen.getByLabelText("本次学习目标"),{target:{value:"我的目标"}});
    fireEvent.click(screen.getByLabelText("允许使用此材料固定版本进行本地出题与练习"));
    fireEvent.click(screen.getByRole("button",{name:"保存材料授权"}));
    await waitFor(()=>expect(screen.getByRole("button",{name:"保存学习草稿"})).toBeEnabled());
    expect(mock.working.session.clearSaved).toHaveBeenCalled();
    expect(screen.queryByText("draft save proof mismatch")).not.toBeInTheDocument();
    expect(Object.keys(mock.working.state.drafts)).toHaveLength(0);
  });
  it("selects the original learning failure and leaves the unsaved goal in place",async()=>{
    resetDiagnostics();
    await journal();
    render(<DeepTutorLearningPanel document={material}/>);
    await waitFor(()=>expect(screen.getByLabelText("本次学习目标")).toBeEnabled());
    fireEvent.change(screen.getByLabelText("本次学习目标"),{target:{value:"PRIVATE_STUDY_GOAL"}});
    mock.call.mockImplementation(async(op,payload)=>{
      if(op!=="document_draft")return transport(op,payload);
      const failure=new ApiError(503,"PRIVATE_SAVE_ERROR","unavailable");
      recordDiagnosticFailure(op,failure,beginDiagnosticObservation());
      throw failure;
    });
    fireEvent.click(screen.getByRole("button",{name:"保存学习草稿"}));
    const open=await screen.findByRole("button",{name:"查看诊断：材料练习操作详情"});
    const {result}=renderHook(useDiagnosticState);
    const row=result.current.entries[0];
    expect(row.automatic).toBe(true);
    act(()=>recordDiagnosticFailure("document_get",{status:404},beginDiagnosticObservation()));
    const calls=mock.call.mock.calls.length;
    fireEvent.click(open);
    expect(result.current.selected).toBe(row.sequence);
    expect(result.current.entries).toHaveLength(2);
    expect(JSON.stringify(result.current)).not.toContain("PRIVATE_");
    expect(mock.call).toHaveBeenCalledTimes(calls);
    expect(screen.getByDisplayValue("PRIVATE_STUDY_GOAL")).toBeInTheDocument();
    act(resetDiagnostics);
  });
  it("recovers a lost save acknowledgement by readback, preserving and clearing its exact draft",async()=>{
    const original=await journal();render(<DeepTutorLearningPanel document={material}/>);
    await waitFor(()=>expect(screen.getByLabelText("本次学习目标")).toBeEnabled());
    fireEvent.change(screen.getByLabelText("本次学习目标"),{target:{value:"回执丢失也要保留"}});
    let lost=true;mock.call.mockImplementation(async(op,payload)=>{
      const result=await transport(op,payload);
      if(op==="document_draft"&&lost){lost=false;throw new ApiError(503,"save response lost");}return result;
    });
    fireEvent.click(screen.getByRole("button",{name:"保存学习草稿"}));
    await screen.findByRole("heading", {name:"学习记录保存尚未确认"});
    const diagnostics=renderHook(useDiagnostics);
    fireEvent.click(screen.getByRole("button",{name:"查看诊断：材料练习操作详情"}));
    expect(diagnostics.result.current[0].payload).toMatchObject({error:"save response lost"});
    expect(mock.working.state.drafts[original.document!.document_id]).toBeDefined();
    const writes=events.filter(op=>op==="document_draft").length;
    fireEvent.click(screen.getByRole("button",{name:"查询原请求与已保存记录"}));
    await waitFor(()=>expect(screen.getByRole("button",{name:"保存学习草稿"})).toBeEnabled());
    expect(screen.getByDisplayValue("回执丢失也要保留")).toBeInTheDocument();expect(Object.keys(mock.working.state.drafts)).toHaveLength(0);
    expect(events.filter(op=>op==="document_draft")).toHaveLength(writes);
  });
  it("shows every option key when the model returns an ordered option list",async()=>{
    candidateOptions=["一","二","三","四"];
    render(<DeepTutorLearningPanel document={material}/>);
    await waitFor(()=>expect(screen.getByLabelText("本次学习目标")).toBeEnabled());
    fireEvent.change(screen.getByLabelText("本次学习目标"),{target:{value:"理解材料"}});
    fireEvent.click(screen.getByLabelText("允许使用此材料固定版本进行本地出题与练习"));fireEvent.click(screen.getByRole("button",{name:"保存材料授权"}));
    await waitFor(()=>expect(screen.getByRole("button",{name:"生成一道题目候选"})).toBeEnabled());fireEvent.click(screen.getByRole("button",{name:"生成一道题目候选"}));
    const control=await screen.findByLabelText("你确认的正确选项");
    expect([...control.querySelectorAll("option")].map(option=>option.getAttribute("value"))).toEqual(["","A","B","C","D"]);
    expect([...control.querySelectorAll("option")].map(option=>option.getAttribute("data-value"))).toEqual([null,"A","B","C","D"]);
    expect([...control.querySelectorAll("option")].map(option=>option.textContent)).toEqual(["请选择","A","B","C","D"]);
    const goal=screen.getByLabelText("本次学习目标");
    expect(goal).toHaveAttribute("readonly");
    expect(goal).toHaveAccessibleDescription(/开始新一轮后可修改目标/);
    const next=screen.getByRole("button",{name:"保留历史并开始新一轮"});
    expect(next).toBeEnabled();
    fireEvent.change(control,{target:{value:"A"}});
    expect(next).toBeDisabled();
    expect(screen.getByText("请先保存学习草稿，再开始新一轮。")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button",{name:"保存学习草稿"}));
    await waitFor(()=>expect(next).toBeEnabled());
    fireEvent.click(next);
    fireEvent.click(await screen.findByRole("button",{name:"取消"}));
    expect(goal).toHaveValue("理解材料");
    expect(screen.getByLabelText("你确认的正确选项")).toHaveValue("A");
  });
  it("offers the full material-to-feedback click flow with separate grants and honest result labels",async()=>{
    render(<DeepTutorLearningPanel document={material}/>);
    await waitFor(()=>expect(screen.getByLabelText("本次学习目标")).toBeEnabled());
    fireEvent.change(screen.getByLabelText("本次学习目标"),{target:{value:"理解材料"}});
    expect(screen.getByRole("button",{name:"生成一道题目候选"})).toBeDisabled();
    fireEvent.click(screen.getByLabelText("允许使用此材料固定版本进行本地出题与练习"));fireEvent.click(screen.getByRole("button",{name:"保存材料授权"}));
    await waitFor(()=>expect(screen.getByRole("button",{name:"生成一道题目候选"})).toBeEnabled());fireEvent.click(screen.getByRole("button",{name:"生成一道题目候选"}));
    await waitFor(()=>expect(screen.getByLabelText("你确认的正确选项")).toBeEnabled());
    expect(screen.getByLabelText("你确认的正确选项")).toHaveValue("");fireEvent.change(screen.getByLabelText("你确认的正确选项"),{target:{value:"A"}});
    fireEvent.click(screen.getByLabelText("我已核对题目和答案，作为人工声明的答案键保存"));fireEvent.click(screen.getByRole("button",{name:"接纳为练习题"}));
    await screen.findByText(/你已在复核中看过答案/);
    expect(screen.getByRole("button",{name:"建立本次材料练习"})).toBeDisabled();fireEvent.click(screen.getByLabelText("允许使用此接纳题目固定版本进行本地评分"));fireEvent.click(screen.getByRole("button",{name:"保存题目授权"}));
    await waitFor(()=>expect(screen.getByRole("button",{name:"建立本次材料练习"})).toBeEnabled());fireEvent.click(screen.getByRole("button",{name:"建立本次材料练习"}));
    await waitFor(()=>expect(screen.getByRole("button",{name:"开始本次作答"})).toBeEnabled());fireEvent.click(screen.getByRole("button",{name:"开始本次作答"}));
    await waitFor(()=>expect(screen.getByLabelText("作答选项")).toBeEnabled());fireEvent.change(screen.getByLabelText("作答选项"),{target:{value:"A"}});fireEvent.click(screen.getByRole("button",{name:"保存作答并评分"}));
    await screen.findByText(/本地评分：与人工答案键一致/);
    await waitFor(()=>expect(screen.getByLabelText("本人的反馈与学习需要")).toBeEnabled());expect(screen.getByLabelText("本人的反馈与学习需要")).toHaveAttribute("maxLength","300");
    fireEvent.change(screen.getByLabelText("本人的反馈与学习需要"),{target:{value:"请增加例子"}});fireEvent.click(screen.getByRole("button",{name:"保存反馈与教学策略"}));
    expect(await screen.findByRole("heading",{name:"已保存的本人反馈"})).toBeInTheDocument();
    expect(events.filter(op=>op==="learning_deeptutor_question_turn")).toHaveLength(1);expect(events).not.toContain("learning_review");
    expect(Object.keys(mock.working.state.drafts)).toHaveLength(0);
  });
});

describe("new bounded teaching journey with JSON transport",()=>{
  it("copies only workspace identity and uses a new journal after restore",async()=>{
    const session=new DeepTutorJourneySession(snapshot(material),{...scope,schema:"archeaxis.ui-working-state/v1",state:{privateDraft:"must not copy"}} as typeof scope,mock.call);
    expect(session.value.schema).toBe("archeaxis.deeptutor-journey/v1");expect(session.value).not.toHaveProperty("state");
    await session.save();const first=session.document!.document_id;
    const restored=new DeepTutorJourneySession(snapshot(material),{...scope,restore_epoch:"epoch_new"},mock.call);await restored.load();await restored.save();
    expect(restored.document!.document_id).not.toBe(first);
  });
  it("persists the request before generation and recovers the original result without replay",async()=>{
    const session=await journal();session.value.purpose="理解材料";await session.act("material_grant","本人确认");generationUnknown=true;
    await expect(session.act("generate")).rejects.toThrow("response lost");expect(session.unresolved).toBe(true);
    const identity=await journeyIdentity(snapshot(material),scope);expect((documents.get(identity.document_id)!.editor_json as any).attrs.archeaxis_deeptutor_journey.pending.kind).toBe("generate");
    const generationIndex=events.indexOf("learning_deeptutor_question_turn");expect(events[generationIndex-1]).toBe("document_get");
    const reopened=new DeepTutorJourneySession(snapshot(material),scope,mock.call);await reopened.load();await reopened.recover();
    expect(reopened.value.candidate).toBeDefined();expect(reopened.unresolved).toBe(false);expect(events.filter(x=>x==="learning_deeptutor_question_turn")).toHaveLength(1);
  });
  it("completes the two-grant reference practice and keeps feedback as learner report",async()=>{
    const session=await journal();session.value.purpose="理解材料";await session.act("material_grant","允许材料");await session.act("generate");
    session.value.correct_answer="A";await session.act("accept");await expect(session.act("activity")).rejects.toThrow("均需明确授权");
    await session.act("question_grant","允许题目");await session.act("activity");await session.act("start");session.value.answer="A";await session.act("grade");session.value.reflection="请增加例子";await session.act("feedback");
    const request=mock.call.mock.calls.find(([op])=>op==="learning_deeptutor_teaching_feedback")![1].body;expect(request.updates[0].basis).toBe("learner_report");
    expect(events.some(op=>["learning_review","assessment_create"].includes(op))).toBe(false);expect(session.result?.state).toBe("submitted");
    const reopened=new DeepTutorJourneySession(snapshot(material),scope,mock.call);await reopened.load();expect(reopened.result?.state).toBe("submitted");
    await reopened.newRound();expect(reopened.value.question).toBeUndefined();expect(reopened.unresolved).toBe(false);
    expect(Object.values(reopened.value).some(value=>value===undefined)).toBe(false);
  });
  it("refuses a new provider operation when the material version changed",async()=>{
    const session=await journal();session.value.purpose="理解材料";await session.act("material_grant","确认");documents.set(material.document_id,{...material,version:2});
    await expect(session.act("generate")).rejects.toThrow("材料版本已变化");expect(events).not.toContain("learning_deeptutor_question_turn");
  });
  it("validates feedback before freezing a request or sending writes",async()=>{
    const session=await journal();session.value.purpose="理解材料";session.value.reflection="字".repeat(301);events=[];
    await expect(session.act("feedback")).rejects.toThrow("300");expect(session.value.pending).toBeUndefined();
    expect(events).toEqual(["document_get"]);
    session.value.reflection="例子";session.value.feedback={...snapshot(material),version:0};events=[];
    await expect(session.act("feedback")).rejects.toThrow("CORE_DTO_INVALID");expect(session.value.pending).toBeUndefined();expect(events).toEqual(["document_get"]);
  });

  it("retains the study goal after confirmed disabled generation and waits for the next explicit attempt",async()=>{
    const session=await journal();
    session.value.purpose="保留学习目标";
    await session.act("material_grant","本人同意为此材料出题");
    mock.call.mockImplementation(async(op,payload)=>{
      if(op==="learning_deeptutor_question_turn"){
        const error=new ApiError(409,"DeepTutor 出题已停用");
        error.deeptutorReason="question_turn_capability_disabled";
        throw error;
      }
      return transport(op,payload);
    });
    await expect(session.act("generate")).rejects.toThrow("已停用");
    expect(session.unresolved).toBe(false);
    expect(session.value.purpose).toBe("保留学习目标");
    expect(session.value.pending).toBeUndefined();
    expect(mock.call.mock.calls.filter(([op])=>op==="learning_deeptutor_question_turn")).toHaveLength(1);
    mock.call.mockImplementation(transport);
    await session.act("generate");
    expect(session.value.candidate).toBeDefined();
    expect(mock.call.mock.calls.filter(([op])=>op==="learning_deeptutor_question_turn")).toHaveLength(2);
  });
  it("keeps local input when an unknown save reads back a conflicting journal",async()=>{
    const session=new DeepTutorJourneySession(snapshot(material),scope,mock.call);await session.load();session.value.purpose="必须保留的本人输入";
    mock.call.mockImplementation((op,payload)=>{
      if(op==="document_create"){
        const other=json(payload);other.body.editor_json.attrs.archeaxis_deeptutor_journey.purpose="另一编辑视图的内容";
        return transport(op,other);
      }
      return transport(op,payload);
    });
    await expect(session.save()).rejects.toThrow("保存读回未确认");
    await expect(session.recover()).rejects.toThrow("本地输入已保留");
    expect(session.value.purpose).toBe("必须保留的本人输入");expect(session.unresolved).toBe(true);expect(session.document).toBeNull();
    expect(events.filter(op=>op==="document_create")).toHaveLength(1);
  });
});

it("merges an explicitly selected classroom prompt into the existing draft and reopens the same material journal",async()=>{
  const saved=await journal();
  saved.value.purpose="辨别潮差和水深";
  await saved.save();
  const reviewGoal="复习第 1 题：如何计算潮差？";
  events=[];
  const first=render(<DeepTutorLearningPanel document={material} reviewGoal={reviewGoal}/>);
  const add=await screen.findByRole("button",{name:"加入本次学习目标"});
  const goal=screen.getByLabelText("本次学习目标");
  expect(goal).toHaveValue("辨别潮差和水深");
  fireEvent.change(goal,{target:{value:"先查潮位表"}});
  fireEvent.click(add);
  const merged="先查潮位表\n"+reviewGoal;
  expect(goal).toHaveFocus();
  expect(goal).toHaveValue(merged);
  expect(events).toEqual(["document_get"]);
  fireEvent.click(screen.getByRole("button",{name:"保存学习草稿"}));
  expect(await screen.findByText(/已保存并读回本次学习记录/)).toBeVisible();
  first.unmount();
  render(<DeepTutorLearningPanel document={material}/>);
  await waitFor(()=>expect(screen.getByLabelText("本次学习目标")).toHaveValue(merged));
  expect(events).toEqual(["document_get","document_draft","document_get","document_get"]);
});

it("leaves long personal goals intact instead of truncating a classroom prompt",async()=>{
  const goal="潮".repeat(3999);
  const saved=await journal();
  saved.value.purpose=goal;
  await saved.save();
  render(<DeepTutorLearningPanel document={material} reviewGoal="复习第 1 题：如何计算潮差？"/>);
  expect(await screen.findByText(/合并后超过 4000 字/)).toBeVisible();
  expect(screen.queryByRole("button",{name:"加入本次学习目标"})).toBeNull();
  expect(screen.getByLabelText("本次学习目标")).toHaveValue(goal);
});

it("continues from a learning record only with the pinned material, goal and workspace",async()=>{
  const s=new DeepTutorJourneySession(snapshot(material),scope,mock.call);
  await s.load();s.value.purpose="比对西窗两次照度";await s.save();
  const record=s.document!;
  expect(await savedLearningGoal(material,scope)).toBe(s.value.purpose);
  mock.call.mockImplementation(async(op:string,payload:Record<string,unknown>)=>{
    if(op==="document_version"&&payload.document_id===material.document_id&&payload.version===1)return material;
    if(op==="document_get")return {...material,version:2,content_sha256:"d".repeat(64)};
    throw new Error("unexpected request");
  });
  expect(await readStudyRecord(record,scope)).toMatchObject({doc:material,status:"historical",purpose:"比对西窗两次照度"});
  await expect(readStudyRecord(record,{...scope,restore_epoch:"another"})).rejects.toThrow("当前工作区");
  mock.call.mockResolvedValueOnce({...material,content_sha256:"c".repeat(64)});
  await expect(readStudyRecord(record,scope)).rejects.toThrow("材料版本不一致");
});
