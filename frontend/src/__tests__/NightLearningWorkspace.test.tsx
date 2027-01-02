import {beforeEach, expect, it, vi} from "vitest";
import {fireEvent, render, screen, within} from "@testing-library/react";
import type {DocumentDto} from "../api/generated/core-contract";
import type {ResearchDocument} from "../api/generated/research-contract";
import type {RecordView} from "../api/generated/teaching-contract";
import {surfaceCommands} from "../presentation/contextActions";
import {CanonicalTeachingSpace} from "../spaces/CanonicalTeachingSpace";
import {CanonicalLearningJourneySpace} from "../spaces/CanonicalLearningJourneySpace";
import {LearningPracticeList} from "../spaces/LearningPracticeList";
import {OrbitResearch} from "../spaces/OrbitResearch";

// Synthetic Core replies exercise the React controls and command bindings only.
const read=vi.hoisted(()=>vi.fn());
vi.mock("../api/core",()=>({coreCommand:read}));
beforeEach(()=>{read.mockReset();});

function source(id:string){
  return {kind:"source" as const,source_id:"source_"+id,sha256:id.repeat(64)};
}
it("SIMULATED P05 keeps the two saved sources separate from manual verification and rejects stale commands",async()=>{
  const a=source("a"),b=source("b");
  const value:ResearchDocument={
    schema:"archeaxis.research/v1",question:"研究中的问题",hypotheses:[],methods:[],experiments:[],
    counterevidence:[],conclusions:[],unresolved:[],
    materials:[{id:"first",reference:a,note:"个人摘录甲"},{id:"second",reference:b,note:"个人摘录乙"},
      {id:"same",reference:{...b,source_id:"another_id"},note:"重复原件"}],
  };
  read.mockRejectedValue(new Error("no display name"));
  const open=vi.fn();
  const props={value,open,doc:{document_id:"research_1",version:1,content_sha256:"c".repeat(64)} as DocumentDto,
    history:vi.fn(),decode:()=>null};
  const page=render(<OrbitResearch {...props}/>);
  expect(screen.getByText("本次已打开 0 / 2 项")).toBeVisible();
  const button=screen.getByRole("button",{name:"打开来源 1 原文"});
  const surface=button.closest("article")!;
  expect(surface.dataset.contextIdentity).not.toContain("个人摘录乙");
  expect(surface.dataset.contextIdentity).toContain(b.sha256);
  const commands=surfaceCommands(surface);
  expect(commands.map(action=>action.label)).toEqual(["打开来源 1 原文"]);
  commands[0].run();
  expect(open).toHaveBeenCalledWith(expect.objectContaining({id:"second",reference:b}),button);
  expect(screen.queryByRole("checkbox")).toBeNull();
  page.rerender(<OrbitResearch {...props} opened={b}/>);
  expect(await screen.findByText("本次已打开 1 / 2 项")).toBeVisible();
  expect(screen.getByText("已核对 0 项")).toBeVisible();
  fireEvent.click(screen.getByRole("checkbox"));
  expect(screen.getByText("已核对 1 项")).toBeVisible();
  expect(surfaceCommands(surface)).toHaveLength(1);
  page.rerender(<OrbitResearch {...props} opened={b} failed={[b]}/>);
  expect(screen.getByText("本次已打开 0 / 2 项")).toBeVisible();
  expect(screen.getByText("已核对 0 项")).toBeVisible();
  expect(commands[0].current()).toBe(false);
  expect(screen.getByText("来源独立性待人工确认")).toBeVisible();
  expect(read.mock.calls.every(([op])=>op==="source_get")).toBe(true);
});

it("SIMULATED P06 filters saved courses and preserves the real learning-goal route without creating a course",async()=>{
  read.mockImplementation(async (op:string)=>{
    if(op==="course_list")return {items:[{manifest_id:"lesson_a",title:"阅读课件",status:"candidate",human_review_required:true,stale:false}],next_cursor:null};
    if(op==="learning_items")return {items:[],count:0};
    throw Error(op);
  });
  const go=vi.fn();
  render(<CanonicalLearningJourneySpace libraryTabs pageId="06" onOpenPage={go}/>);
  const shelf=within(await screen.findByRole("region",{name:"我的学习"}));
  const course=shelf.getByRole("button",{name:/阅读课件/});
  const action=surfaceCommands(course.closest("li")!)[0];
  expect(action.label).toBe("打开此课件");
  fireEvent.click(shelf.getByRole("button",{name:"资料与目标"}));
  expect(shelf.queryByRole("button",{name:/阅读课件/})).toBeNull();
  expect(action.current()).toBe(false);
  fireEvent.click(shelf.getByRole("button",{name:/编辑学习目标/}));
  expect(go).toHaveBeenCalledWith("08");
  expect(read.mock.calls.every(([op])=>op==="course_list"||op==="learning_items")).toBe(true);
});

it("SIMULATED P08 reports input progress but does not treat an inserted outline as the learner's answer",async()=>{
  read.mockResolvedValue({items:[],next_cursor:null});
  render(<CanonicalTeachingSpace pageId="08"/>);
  await screen.findByText(/本页尚无已保存记录/);
  fireEvent.click(screen.getByRole("button",{name:"新建记录或编辑草稿"}));
  const progress=screen.getByRole("region",{name:"准备进度"});
  fireEvent.click(screen.getByRole("button",{name:"插入学习目标简报提纲"}));
  expect(progress).toHaveTextContent("待写正文");
  fireEvent.change(screen.getByRole("textbox",{name:"内容"}),{target:{value:"我想分清两种解释。"}});
  expect(progress).toHaveTextContent("正文已填写");
  expect(screen.getByRole("button",{name:"保存内容记录"})).not.toHaveAttribute("data-context-command");
  expect(read.mock.calls.every(([op])=>op==="teaching_list")).toBe(true);
});

function teaching(id:string,parent:string|null):RecordView {
  return {record:{schema:"archeaxis.teaching-record/v2",record_id:id,kind:parent?"delivery":"proposal",
    knowledge_id:"knowledge_v1",knowledge_version:"knowledge_v1",course_id:null,parent_id:parent,
    purpose:parent?"内容稿":"讲解安排",scope:"personal",privacy:"local_only",content:parent?"内容正文":"方案正文",
    feedback_class:null,assessment_id:null,rubric_version:null,assisted:false,producer_kind:"human_authored"},
    content_sha256:(parent?"a":"b").repeat(64),withdrawn:false,scoring_status:"not_scored"};
}

it.each(["matched","wrong-sha","withdrawn","wrong-knowledge"])("SIMULATED P10 re-reads both records before comparison (%s)",async mode=>{
  const parent=teaching("proposal_sample",null),child=teaching("delivery_sample",parent.record.record_id);
  read.mockImplementation(async(op:string,p?:{record_id:string})=>{
    if(op==="teaching_list")return {items:[child,parent],next_cursor:null};
    if(op!=="teaching_get")throw Error(op);
    if(p?.record_id===child.record.record_id)return child;
    if(p?.record_id!==parent.record.record_id)throw Error("unbound parent");
    if(mode==="wrong-sha")return {...parent,content_sha256:"e".repeat(64)};
    if(mode==="withdrawn")return {...parent,withdrawn:true};
    if(mode==="wrong-knowledge")return {...parent,record:{...parent.record,knowledge_id:"other",knowledge_version:"other"}};
    return parent;
  });
  render(<CanonicalTeachingSpace pageId="10"/>);
  fireEvent.click(await screen.findByRole("button",{name:"交付 · 内容稿"}));
  const trigger=await screen.findByRole("button",{name:"对照关联的父记录"});
  expect(trigger.dataset.contextCommand).toBe("compare");
  fireEvent.click(trigger);
  if(mode==="matched"){
    const compared=await screen.findByRole("region",{name:"已保存记录对照"});
    expect(compared).toHaveTextContent("内容正文");
    expect(compared).toHaveTextContent("方案正文");
    fireEvent.click(screen.getByRole("button",{name:"收起记录对照"}));
  }else{
    expect(await screen.findByText(/无法核对两条记录的关联与版本/)).toBeVisible();
  }
  expect(screen.queryByRole("region",{name:"已保存记录对照"})).toBeNull();
  expect(screen.getByRole("article",{name:"已保存内容记录"})).toHaveTextContent("内容正文");
  expect(read.mock.calls.map(([op])=>op)).toEqual(["teaching_list","teaching_get","teaching_get","teaching_get"]);
});

it("SIMULATED P11 redirects a superseded course to its historical answer, never a live submission",async()=>{
  const key="course:history:artifact:lesson";
  read.mockImplementation(async(op:string)=>{
    if(op==="learning_items")return {count:1,items:[{item_key:key,display_title:"原课问题",next_review:null}]};
    if(op==="assessment_get")return {item_key:key,assessment_id:"assessment_a",question:"原题",knowledge_id:"v1",
      knowledge_version:"v1",knowledge_state:{knowledge_id:"v1",status:"accepted",currentness:"superseded",active:false}};
    throw Error(op);
  });
  const open=vi.fn();
  render(<LearningPracticeList open={open} courses={vi.fn()} tools={null}/>);
  const row=(await screen.findByText("历史答卷 · 只读")).closest("li")!;
  expect(row.dataset.contextIdentity).toContain(key);
  const commands=surfaceCommands(row);
  expect(commands.map(action=>action.label)).toEqual(["查看历史答卷"]);
  commands[0].run();
  expect(open).toHaveBeenCalledWith(key,"12");
  expect(read.mock.calls.every(([op])=>op==="learning_items"||op==="assessment_get")).toBe(true);
});
