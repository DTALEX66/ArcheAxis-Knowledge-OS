import {storedReview} from "./fixtures/storedReview";
let last:ReturnType<typeof storedReview>|undefined;
import {findLearningItemButton,getLearningItemButton} from "../test/learningQueue";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CanonicalLearningSpace } from "../spaces/CanonicalLearningSpace";
import { CoreWorkingStateSession, isSavedPracticeReturn, type WorkingRead, type WorkingTransport } from "../presentation/coreWorkingState";
import { DraftRecoveryScope, useDraftRecoveryRegistry } from "../workspace/draftRecovery";
import { CoreWorkingStateProvider } from "../presentation/useCoreWorkingState";

const call = vi.hoisted(() => vi.fn());
vi.mock("../api/core", () => ({ coreCommand: call }));
const assessment = (key:string, version="v1") => ({ assessment_id:`assessment_${key}_${version}`, question:`question ${key}`, content:`content ${key}`, knowledge_version:version });
afterEach(()=>vi.restoreAllMocks());
beforeEach(() => {
  last=undefined;call.mockReset();
  call.mockImplementation(async (op:string, payload:any) => {
    if(op==="learning_items") return {items:[{item_key:"a"},{item_key:"b"}]};
    if(op==="learning_state") return {item_key:payload.item_key,learner:{assessment:assessment(payload.item_key)},machine:{status:"not_recorded"}};
    if(op==="learning_history") return last && last.history.item_key===payload.item_key ? last.history : {events:[]};
    throw new Error(`Unexpected ${op}`);
  });
});
function fixture() {
  let server:WorkingRead={schema:"archeaxis.ui-working-state/v1",workspace_id:"a".repeat(32),restore_epoch:"initial",state_revision:0,state:{drafts:{},opened_documents:[],active_document:null,page_id:"06",pending_original:null},draft_digests:{},pending_document_id:null,recovery_candidates:null,recovery_requires_confirmation:false};
  const transport:WorkingTransport={read:async()=>structuredClone(server),write:vi.fn(async request=>{server={...server,state:structuredClone(request.state),state_revision:server.state_revision+1};return structuredClone(server);}),clearSaved:vi.fn(),recover:vi.fn()};
  return {transport,session:new CoreWorkingStateSession(transport),server:()=>server};
}
it("returns directly to the one matching saved practice without waiving another guard",async()=>{
  const {session,transport}=fixture();await session.load();
  const practiceOnly=new Set(["learning-review:active"]);
  const owners=new Set([...practiceOnly,"core-working-state"]);
  const draft={item_key:"a",assessment_id:"assessment_a_v1",knowledge_version:"v1",answer:"尚未提交",checked_correct:null,rating:null,answer_revealed:false};
  session.rememberLearningDraft(draft);
  const canReturn=()=>isSavedPracticeReturn(session.getSnapshot(),session.getSnapshot().state.learning_drafts![draft.assessment_id],owners,practiceOnly);
  expect(canReturn()).toBe(false);
  await session.flush();
  const view=session.getSnapshot(), live=view.state.learning_drafts![draft.assessment_id];
  expect(canReturn()).toBe(true);
  for (const owner of ["learning-review:busy","editor:dirty","teaching:other"])
    expect(isSavedPracticeReturn(view,live,new Set([...owners,owner]),practiceOnly)).toBe(false);
  for (const status of ["blocked","recovery","saving","unsaved"] as const)
    expect(isSavedPracticeReturn({...view,status},live,owners,practiceOnly)).toBe(false);
  expect(isSavedPracticeReturn(view,{...live,knowledge_version:"v2"},owners,practiceOnly)).toBe(false);
  const changed={...view.server!,state:{...view.state,learning_drafts:{[draft.assessment_id]:{...live,answer:"另一份草稿"}}}};
  expect(isSavedPracticeReturn({...view,server:changed},live,owners,practiceOnly)).toBe(false);
  expect(transport.write).toHaveBeenCalledTimes(1);
  session.rememberLearningDraft({...draft,item_key:"b",assessment_id:"assessment_b_v1"});
  await session.flush();
  expect(canReturn()).toBe(false);
});

it("protects a pending review even when its exact draft has been read back",async()=>{
  const {session}=fixture();await session.load();
  const draft={item_key:"a",assessment_id:"assessment_a_v1",knowledge_version:"v1",answer:"原答",checked_correct:true,rating:3,answer_revealed:true};
  session.rememberLearningDraft(draft);await session.flush();
  await session.freezeReview({item_key:"a",client_event_id:"event",origin_restore_epoch:"initial",
    body:{item_key:"a",client_event_id:"event",answer:"原答",assessment_id:draft.assessment_id,knowledge_version:"v1",correct:true,rating:3}});
  const view=session.getSnapshot();
  expect(isSavedPracticeReturn(view,view.state.learning_drafts![draft.assessment_id],new Set(["core-working-state"]),new Set())).toBe(false);
});

it("preserves independent unsubmitted answers and checks when switching a -> b -> a",async()=>{
  const f=fixture();await f.session.load();
  render(<CoreWorkingStateProvider session={f.session}><CanonicalLearningSpace/></CoreWorkingStateProvider>);
  const user=userEvent.setup();await user.click(await findLearningItemButton("a"));
  await user.type(await screen.findByLabelText("本次答案"),"  answer A\n第二行  ");
  await user.click(screen.getByRole("button",{name:"查看答案与核对内容"}));
  await user.click(screen.getByLabelText("回答正确"));await user.selectOptions(screen.getByLabelText("学习者自评"),"3");
  await user.click(getLearningItemButton("b"));
  await user.type(await screen.findByLabelText("本次答案"),"answer B");
  await user.click(getLearningItemButton("a"));
  await waitFor(()=>expect(screen.getByLabelText("本次答案")).toHaveValue("  answer A\n第二行  "));
  expect(screen.getByLabelText("回答正确")).toBeChecked();expect(screen.getByLabelText("学习者自评")).toHaveValue("3");
  await user.click(getLearningItemButton("b"));await waitFor(()=>expect(screen.getByLabelText("本次答案")).toHaveValue("answer B"));
  expect(call.mock.calls.some(([op])=>op==="learning_review")).toBe(false);
});
it("reopens an unsubmitted answer from a new Core working-state session without creating a review event",async()=>{
  const f=fixture();await f.session.load();const first=render(<CoreWorkingStateProvider session={f.session}><CanonicalLearningSpace/></CoreWorkingStateProvider>);
  const user=userEvent.setup();await user.click(await findLearningItemButton("a"));await user.type(await screen.findByLabelText("本次答案"),"尚未提交的答案");
  await act(async()=>{await f.session.flush();});first.unmount();
  const reopened=new CoreWorkingStateSession(f.transport);await reopened.load();render(<CoreWorkingStateProvider session={reopened}><CanonicalLearningSpace initialItemKey="a"/></CoreWorkingStateProvider>);
  await waitFor(()=>expect(screen.getByLabelText("本次答案")).toHaveValue("尚未提交的答案"));
  expect(screen.getByLabelText("本次答案")).not.toBeDisabled();expect(f.server().state.pending_reviews).toBeUndefined();
  expect(call.mock.calls.some(([op])=>op==="learning_review")).toBe(false);
});
it("retains an old assessment answer separately when the item's current assessment changes",async()=>{
  const f=fixture();await f.session.load();render(<CoreWorkingStateProvider session={f.session}><CanonicalLearningSpace/></CoreWorkingStateProvider>);
  const user=userEvent.setup();await user.click(await findLearningItemButton("a"));await user.type(await screen.findByLabelText("本次答案"),"original revision answer");
  await user.click(getLearningItemButton("b"));await screen.findByText("question b");
  const original=call.getMockImplementation()!;call.mockImplementation(async(op,payload)=>op==="learning_state"&&payload.item_key==="a"?{item_key:"a",learner:{assessment:assessment("a","v2")},machine:{status:"not_recorded"}}:original(op,payload));
  await user.click(getLearningItemButton("a"));await waitFor(()=>expect(screen.getByLabelText("本次答案")).toHaveValue(""));
  await user.type(screen.getByLabelText("本次答案"),"new revision answer");
  expect(f.session.getSnapshot().state.learning_drafts?.assessment_a_v1.answer).toBe("original revision answer");
  expect(f.session.getSnapshot().state.learning_drafts?.assessment_a_v2.answer).toBe("new revision answer");
  expect(within(document.querySelector<HTMLElement>('[data-assessment-id="assessment_a_v1"]')!).getByLabelText("草稿答案")).toHaveValue("original revision answer");
  expect(call.mock.calls.some(([op])=>op==="learning_review")).toBe(false);
});
it("ignores a delayed question readback after another question has been edited",async()=>{
  const f=fixture();await f.session.load();let release!:(value:unknown)=>void;
  const original=call.getMockImplementation()!;call.mockImplementation(async(op,payload)=>op==="learning_state"&&payload.item_key==="a"?new Promise(resolve=>{release=resolve;}):original(op,payload));
  render(<CoreWorkingStateProvider session={f.session}><CanonicalLearningSpace/></CoreWorkingStateProvider>);
  const user=userEvent.setup();await user.click(await findLearningItemButton("a"));await user.click(getLearningItemButton("b"));
  await user.type(await screen.findByLabelText("本次答案"),"belongs to B");
  await act(async()=>release({item_key:"a",learner:{assessment:assessment("a")},machine:{status:"not_recorded"}}));
  expect(screen.getByText("question b")).toBeInTheDocument();expect(screen.getByLabelText("本次答案")).toHaveValue("belongs to B");
  expect(Object.keys(f.session.getSnapshot().state.learning_drafts??{})).toEqual(["assessment_b_v1"]);
});
it("keeps both drafts on an uncertain review and clears only the exactly submitted draft after confirmation",async()=>{
  const f=fixture();await f.session.load();let attempts=0;
  const original=call.getMockImplementation()!;call.mockImplementation(async(op,payload)=>{if(op==="learning_review"){if(++attempts===1)throw new Error("lost receipt");return (last=storedReview(payload.body)).receipt;}return original(op,payload);});
  render(<CoreWorkingStateProvider session={f.session}><CanonicalLearningSpace/></CoreWorkingStateProvider>);
  const user=userEvent.setup();await user.click(await findLearningItemButton("b"));await user.type(await screen.findByLabelText("本次答案"),"answer B");
  await user.click(getLearningItemButton("a"));await user.type(await screen.findByLabelText("本次答案"),"  answer A  ");
  await user.click(screen.getByRole("button",{name:"查看答案与核对内容"}));await user.click(screen.getByLabelText("回答正确"));await user.selectOptions(screen.getByLabelText("学习者自评"),"3");
  await user.click(screen.getByRole("button",{name:"记录复习结果"}));await screen.findByText(/复习提交未确认/);
  const frozen=structuredClone(f.session.getSnapshot().state.pending_reviews);
  fireEvent.change(screen.getByLabelText("本次答案"),{target:{value:"must not replace frozen answer"}});
  expect(f.session.getSnapshot().state.pending_reviews).toEqual(frozen);expect(screen.getByLabelText("本次答案")).toHaveValue("  answer A  ");
  expect(Object.keys(f.session.getSnapshot().state.learning_drafts??{})).toHaveLength(2);
  await user.click(screen.getByRole("button",{name:"记录复习结果"}));await screen.findByText(/复习记录已保存/);
  const reviews=call.mock.calls.filter(([op])=>op==="learning_review");expect(reviews[0][1]).toEqual(reviews[1][1]);
  expect(f.session.getSnapshot().state.pending_reviews).toBeUndefined();expect(Object.keys(f.session.getSnapshot().state.learning_drafts??{})).toEqual(["assessment_b_v1"]);
  expect(f.session.getSnapshot().state.learning_drafts?.assessment_b_v1.answer).toBe("answer B");
});
it("opens the pinned learning draft only after the user preserves a restore candidate",async()=>{
  const f=fixture();const candidate={...f.server().state,learning_drafts:{assessment_a_v1:{item_key:"a",assessment_id:"assessment_a_v1",knowledge_version:"v1",answer:"restored answer",checked_correct:null,rating:null,answer_revealed:false}}};
  Object.assign(f.server(),{restore_epoch:"b".repeat(32),recovery_requires_confirmation:true,recovery_candidates:candidate});
  f.transport.recover=vi.fn(async()=>{Object.assign(f.server(),{state:structuredClone(candidate),state_revision:1,recovery_candidates:null,recovery_requires_confirmation:false});return structuredClone(f.server());});
  await f.session.load();render(<CoreWorkingStateProvider session={f.session}><CanonicalLearningSpace initialItemKey="a"/></CoreWorkingStateProvider>);
  expect(screen.queryByLabelText("本次答案")).not.toBeInTheDocument();
  await act(async()=>f.session.recover("preserve"));
  await waitFor(()=>expect(screen.getByLabelText("本次答案")).toHaveValue("restored answer"));
  expect(call.mock.calls.some(([op])=>op==="learning_review")).toBe(false);
});
it("discards only an explicitly confirmed draft and resets the current answer after Core ACK",async()=>{
  const f=fixture();await f.session.load();render(<CoreWorkingStateProvider session={f.session}><CanonicalLearningSpace/></CoreWorkingStateProvider>);
  const user=userEvent.setup();await user.click(await findLearningItemButton("a"));await user.type(await screen.findByLabelText("本次答案"),"discard only on request");
  await user.click(within(document.querySelector<HTMLElement>('[data-assessment-id="assessment_a_v1"]')!).getByLabelText("草稿答案").closest("details")!.querySelector("summary")!);
  await user.click(screen.getByRole("button",{name:"丢弃草稿"}));expect(f.session.getSnapshot().state.learning_drafts?.assessment_a_v1.answer).toBe("discard only on request");
  fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button",{name:"保留答案"}));
  await waitFor(()=>expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
  await user.click(screen.getByRole("button",{name:"丢弃草稿"}));
  fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button",{name:"丢弃答案"}));
  await screen.findByText("已丢弃这份学习草稿。");
  expect(f.session.getSnapshot().state.learning_drafts).toBeUndefined();expect(screen.getByLabelText("本次答案")).toHaveValue("");
  expect(call.mock.calls.some(([op])=>op==="learning_review")).toBe(false);
});
it("refuses an oversized review journal before freezing input and permits freeing another draft",async()=>{
  const f=fixture();const drafts=Object.fromEntries(Array.from({length:15},(_,i)=>{const key=i===0?"a":`item${i}`;const id=i===0?"assessment_a_v1":`assessment_${i}`;return [id,{item_key:key,assessment_id:id,knowledge_version:"v1",answer:"x".repeat(65_536),checked_correct:true,rating:3,answer_revealed:true}];}));
  f.server().state.learning_drafts=drafts;await f.session.load();
  render(<CoreWorkingStateProvider session={f.session}><CanonicalLearningSpace initialItemKey="a"/></CoreWorkingStateProvider>);
  await screen.findByLabelText("本次答案");const user=userEvent.setup();await user.click(screen.getByRole("button",{name:"记录复习结果"}));await screen.findByText(/复习内容与其他草稿合计超过 1 MiB；请先保存或明确丢弃其他草稿/);
  expect(screen.getByLabelText("本次答案")).toBeEnabled();expect(f.session.getSnapshot().status).toBe("ready");expect(f.session.getSnapshot().state.pending_reviews).toBeUndefined();expect(f.transport.write).not.toHaveBeenCalled();
  expect(call.mock.calls.some(([op])=>op==="learning_review")).toBe(false);
  const target=document.querySelector<HTMLElement>('[data-assessment-id="assessment_1"]')!;
  await user.click(target.querySelector("summary")!);
  await user.click(within(target).getByRole("button",{name:"丢弃草稿"}));
  fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button",{name:"丢弃答案"}));
  await screen.findByText("已丢弃这份学习草稿。");
  expect(f.session.getSnapshot().state.learning_drafts?.assessment_1).toBeUndefined();
  expect(f.session.getSnapshot().state.learning_drafts?.assessment_a_v1).toEqual(drafts.assessment_a_v1);
  expect(Object.keys(f.session.getSnapshot().state.learning_drafts??{})).toHaveLength(14);expect(f.session.getSnapshot().status).toBe("ready");
});

it("preserves the first refused paste as copyable, nonpersistent input and protects navigation",async()=>{
  const f=fixture();await f.session.load();
  const flags:{dirty:boolean;practiceDraftOnly:boolean}[]=[];
  const observe=(event:Event)=>{const d=(event as CustomEvent<{owner?:string;dirty:boolean;practiceDraftOnly:boolean}>).detail;if(d?.owner?.startsWith("learning-review:"))flags.push(d);};
  window.addEventListener("archeaxis-draft-dirty",observe);
  let registry:ReturnType<typeof useDraftRecoveryRegistry>;
  function Capture(){registry=useDraftRecoveryRegistry();return null;}
  try{
    const user=userEvent.setup();
    render(<DraftRecoveryScope><Capture/><CoreWorkingStateProvider session={f.session}><CanonicalLearningSpace initialItemKey="a"/></CoreWorkingStateProvider></DraftRecoveryScope>);
    const textarea=await screen.findByLabelText("本次答案");
    const attempted="中".repeat(21_846);
    fireEvent.change(textarea,{target:{value:attempted}});
    await screen.findByText(/学习草稿保存未确认，原答案保留/);
    expect(textarea).toHaveValue("");expect(textarea).toBeDisabled();
    const copyable=screen.getByLabelText("未应用的输入（只读）") as HTMLTextAreaElement;
    expect(copyable).toHaveValue(attempted);expect(copyable.readOnly).toBe(true);
    await user.click(screen.getByRole("button",{name:"全选未应用的输入，按 Ctrl+C 复制"}));
    expect(copyable).toHaveFocus();expect(copyable.selectionEnd).toBe(attempted.length);
    expect(registry!.read()).toEqual([{label:"未应用的学习输入（仅本次会话）",text:attempted}]);
    expect(flags.at(-1)).toMatchObject({dirty:true,practiceDraftOnly:false});
    await user.click(getLearningItemButton("b"));
    expect(screen.getByText("question a")).toBeInTheDocument();expect(copyable).toHaveValue(attempted);
    expect(f.session.getSnapshot().state.learning_drafts).toBeUndefined();
    expect(f.transport.write).not.toHaveBeenCalled();expect(call.mock.calls.some(([op])=>op==="learning_review")).toBe(false);
    await user.click(screen.getByRole("button",{name:"丢弃未应用的输入"}));
    expect(screen.queryByLabelText("未应用的输入（只读）")).not.toBeInTheDocument();
    expect(registry!.read()).toEqual([]);expect(flags.at(-1)).toMatchObject({dirty:false});
    expect(textarea).toBeEnabled();await user.click(getLearningItemButton("b"));await screen.findByText("question b");
    expect(f.transport.write).not.toHaveBeenCalled();
  }finally{window.removeEventListener("archeaxis-draft-dirty",observe);}
});
it("keeps the accepted answer unchanged after a refused edit and never persists the attempted paste",async()=>{
  const f=fixture();await f.session.load();
  const view=render(<CoreWorkingStateProvider session={f.session}><CanonicalLearningSpace initialItemKey="a"/></CoreWorkingStateProvider>);
  const textarea=await screen.findByLabelText("本次答案");
  fireEvent.change(textarea,{target:{value:"保留原来的合法答案"}});
  await waitFor(()=>expect(f.session.getSnapshot().state.learning_drafts?.assessment_a_v1.answer).toBe("保留原来的合法答案"));
  await act(async()=>{await f.session.flush();});
  const original=structuredClone(f.server());vi.mocked(f.transport.write).mockClear();
  const attempted="中".repeat(21_846);fireEvent.change(textarea,{target:{value:attempted}});
  await screen.findByText(/学习草稿保存未确认，原答案保留/);
  expect(textarea).toHaveValue("保留原来的合法答案");
  expect(screen.getByLabelText("未应用的输入（只读）")).toHaveValue(attempted);
  expect(f.session.getSnapshot().state.learning_drafts?.assessment_a_v1.answer).toBe("保留原来的合法答案");
  expect(f.server()).toEqual(original);expect(f.transport.write).not.toHaveBeenCalled();
  expect(call.mock.calls.some(([op])=>op==="learning_review")).toBe(false);
  view.unmount();
  const reopened=new CoreWorkingStateSession(f.transport);await reopened.load();
  render(<CoreWorkingStateProvider session={reopened}><CanonicalLearningSpace initialItemKey="a"/></CoreWorkingStateProvider>);
  await waitFor(()=>expect(screen.getByLabelText("本次答案")).toHaveValue("保留原来的合法答案"));
  expect(screen.queryByLabelText("未应用的输入（只读）")).not.toBeInTheDocument();
});
it("drops refused input on workspace session replacement and never exposes it through recovery",async()=>{
  const a=fixture(),b=fixture();await a.session.load();Object.assign(b.server(),{workspace_id:"b".repeat(32)});await b.session.load();
  let registry:ReturnType<typeof useDraftRecoveryRegistry>;
  function Capture(){registry=useDraftRecoveryRegistry();return null;}
  const app=(session:CoreWorkingStateSession)=><DraftRecoveryScope><Capture/><CoreWorkingStateProvider session={session}><CanonicalLearningSpace initialItemKey="a"/></CoreWorkingStateProvider></DraftRecoveryScope>;
  const view=render(app(a.session));
  fireEvent.change(await screen.findByLabelText("本次答案"),{target:{value:"中".repeat(21_846)}});
  await screen.findByLabelText("未应用的输入（只读）");expect(registry!.read()).toHaveLength(1);
  view.rerender(app(b.session));
  await waitFor(()=>expect(screen.queryByLabelText("未应用的输入（只读）")).not.toBeInTheDocument());
  expect(registry!.read()).toEqual([]);expect(a.transport.write).not.toHaveBeenCalled();expect(b.transport.write).not.toHaveBeenCalled();
});

it("recovers refused input in the exact pinned practice surface without recording or changing its binding",async()=>{
  const f=fixture();await f.session.load();
  const target={item_key:"a",knowledge_id:"v1",knowledge_version:"v1",assessment_id:"assessment_a_v1",source_id:null,anchor_id:null};
  const original=call.getMockImplementation()!;
  call.mockImplementation(async(op,payload)=>op==="learning_state"?{item_key:"a",learner:{assessment:{...assessment("a"),...target}},machine:{status:"not_recorded"}}:original(op,payload));
  render(<CoreWorkingStateProvider session={f.session}><CanonicalLearningSpace initialItemKey="a" expectedJourney={target}/></CoreWorkingStateProvider>);
  const answer=await screen.findByLabelText("本次答案");
  fireEvent.change(answer,{target:{value:"中".repeat(21_846)}});
  expect(await screen.findByLabelText("未应用的输入（只读）")).toHaveValue("中".repeat(21_846));
  expect(screen.getByRole("button",{name:"查看答案与核对内容"})).toBeDisabled();
  expect(f.session.getSnapshot().state.learning_drafts).toBeUndefined();
  expect(f.transport.write).not.toHaveBeenCalled();expect(call.mock.calls.some(([op])=>op==="learning_review")).toBe(false);
});
