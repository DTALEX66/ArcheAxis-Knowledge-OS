import {useDiagnostics, resetDiagnostics} from "../presentation/diagnostics";
import { useState } from "react";
import type { SourceJourneyTarget } from "../presentation/sourceJourney";
import {renderHook} from "@testing-library/react";
import type { Editor } from "@tiptap/core";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {chooseRadix} from "../test/chooseRadix";
import { createHash, webcrypto } from "node:crypto";
import { assertCoreDto } from "../api/generated/core-contract";
import { subRipRows } from "../components/subRipPreview";
import { CanonicalLibrarySpace } from "../spaces/CanonicalLibrarySpace";
import { ArchivedLibrarySpace } from "./archive/ArchivedLibrarySpace";
import { SpaceView } from "../spaces/SpaceView";
import { useSideglassDock } from "../design-system/useSideglassDock";
import { ApiError } from "../api/client";
import { CoreWorkingStateSession, type WorkingRead, type WorkingState } from "../presentation/coreWorkingState";
import { CoreWorkingStateProvider } from "../presentation/useCoreWorkingState";
import { MaterialVisit } from "../presentation/materialVisit";
import { directoryFixture, ORIGINAL_TEST_SCOPE } from "../test/originalDirectoryFixture";
import { JOURNEY_NAMESPACE, JOURNEY_SCHEMA } from "../presentation/deepTutorJourney";

const bridge = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock("../api/core", () => ({ coreCommand: bridge.call }));
const hash = createHash("sha256").update("原文样板").digest("hex");
const source = { source_id: "src_test", source_revision: hash, sha256: hash, original_name: "样板.txt", imported_at: "2026-10-05" };
const createdNotes=new Map<string,unknown>();
function noteAck(payload:Record<string,unknown>) {
  const body=payload.body as {create_request_id:string;title:string;editor_json:typeof doc.editor_json};
  const id="doc_req_"+createHash("sha256").update(body.create_request_id).digest("hex");
  const node=body.editor_json.content[0];
  const saved={...doc,document_id:id,source_id:null,source_revision:null,title:body.title,version:1,
    editor_json:structuredClone(body.editor_json),text_projection:"",blocks:[{block_id:node.attrs.block_id,kind:"paragraph",ordinal:0,node_json:node,text_projection:"",codec_status:"known"}]};
  createdNotes.set(id,saved);return saved;
}
let doc = { document_id: "doc_test", source_id: source.source_id, source_revision: hash, title: source.original_name, version: 1,
  editor_json: { type: "doc", content: [{ type: "paragraph", attrs: { block_id: "p1" }, content: [{ type: "text", text: "已保存笔记" }] }] }, text_projection: "已保存笔记", content_sha256: hash, blocks: [] };

beforeEach(resetDiagnostics);
describe("canonical content sample", () => {
  it("SIMULATED P02 to P03 and back keeps the mounted library reader usable",async()=>{
    const original=bridge.call.getMockImplementation()!;
    bridge.call.mockImplementation(async(op:string,p:Record<string,unknown>)=>{
      if(op==="source_get")return source;
      if(op==="ui_state_read")return ORIGINAL_TEST_SCOPE;
      if(op==="personal_resources_query")return directoryFixture([source],p);
      return original(op,p);
    });
    const library=<CanonicalLibrarySpace purpose="library" onReadSource={vi.fn()}/>;
    const view=render(library);
    await screen.findByRole("button",{name:/^打开原件 样板\.txt/});
    view.rerender(<CanonicalLibrarySpace purpose="reader" initialSourceTarget={{...source,originalOnly:true}}/>);
    expect(await screen.findByRole("heading",{name:"来源 "+source.original_name})).toBeVisible();
    view.rerender(library);
    expect(await screen.findByRole("button",{name:/^打开原件 样板\.txt/})).toBeVisible();
  });
  it("SIMULATED P02 object navigation stays on the formal list and delegates a ledger search document to the reader",async()=>{
    const original=bridge.call.getMockImplementation()!;
    bridge.call.mockImplementation(async(op:string,p:Record<string,unknown>)=>{
      if(op==="search")return {items:[],transforms:[],documents:[{...doc,head:"来源中的文字"}]};
      if(op==="ui_state_read")return ORIGINAL_TEST_SCOPE;
      if(op==="personal_resources_query")return directoryFixture([source],p);
      return original(op,p);
    });
    const open=vi.fn();
    const props={spaceId:"library" as const,uiPageId:"02",onInspect:vi.fn(),onNavigate:vi.fn(),onOpenPage:vi.fn(),onOpenDocument:open};
    const show=(section:string,sequence:number)=><SpaceView {...props} navigation={{spaceId:"library",section,sequence}}/>;
    const view=render(show("anchors",1));
    const focus=()=>document.activeElement;
    await waitFor(()=>expect(focus()).toHaveAttribute("data-section","anchors"));
    expect(focus()).toHaveTextContent("请先选择实际来源原件");
    await screen.findByRole("button",{name:/^打开原件 样板\.txt/});
    view.rerender(show("sources",2));
    await waitFor(()=>expect(focus()).toHaveAttribute("data-section","sources"));
    const sourceButton=await screen.findByRole("button",{name:/^打开原件 样板\.txt/});
    expect(focus()).toContainElement(sourceButton);
    expect(bridge.call).toHaveBeenCalledWith("personal_resources_query",expect.objectContaining({body:expect.objectContaining({filter:expect.objectContaining({kind:"source",library:"materials"})})}));
    act(()=>sourceButton.focus());
    expect(sourceButton).toHaveAttribute("aria-current","true");
    const user=userEvent.setup();
    await user.click(screen.getByRole("button",{name:"浏览知识账本"}));
    await user.click(screen.getByRole("button",{name:"搜索"}));
    const results=await screen.findByRole("list",{name:"普通文档列表"});
    view.rerender(show("documents",3));
    await waitFor(()=>expect(focus()).toHaveAttribute("aria-label","已保存文档"));
    await user.click(await within(results).findByRole("button",{name:/版本 1/}));
    expect(open.mock.calls.map(([id])=>id)).toEqual([doc.document_id]);
    expect(view.container.querySelector(".canonical-sources, .canonical-library, [data-section=import]")).toBeNull();
  });
  it("SIMULATED P02 keeps reading, history and relation actions inside the library drawer",async()=>{
    const navigate=vi.fn();
    render(<CanonicalLibrarySpace purpose="library" onLibraryView={navigate} onReadSource={vi.fn()}/>);
    const rail=within(screen.getByRole("navigation",{name:"资料导航"}));
    expect(rail.getByRole("button",{name:"资料与知识"})).toHaveAttribute("aria-current","page");
    expect(rail.queryByRole("button",{name:"全部原件"})).toBeNull();
    expect(rail.queryByRole("button",{name:"全部内容"})).toBeNull();
    await screen.findByRole("button",{name:/^打开原件 样板\.txt/});
    expect(screen.queryByRole("button",{name:"阅读与编辑"})).toBeNull();
    expect(screen.queryByRole("button",{name:"双链与图谱"})).toBeNull();
    for(const [group,actions] of [
      ["阅读与校对",[["阅读与编辑","03"],["版本与历史","20"]]],
      ["关系与来源",[["双链与图谱","04"],["画布与表达","21"]]],
    ] as const){
      const trigger=rail.getByRole("button",{name:group});
      fireEvent.click(trigger);
      const panel=within(rail.getByRole("group",{name:group}));
      expect(rail.queryByRole("button",{name:"资料与知识"})).toBeNull();
      for(const [action,id] of actions){
        fireEvent.click(panel.getByRole("button",{name:action}));
        expect(navigate).toHaveBeenLastCalledWith(id);
      }
      fireEvent.click(panel.getByRole("button",{name:"返回上一级，"+group}));
      expect(trigger).toHaveFocus();
    }
    fireEvent.click(rail.getByRole("button",{name:"导入导出与互通"}));
    expect(navigate.mock.calls.map(([id])=>id)).toEqual(["03","20","04","21","16"]);
  });
  it.each(["03","20"] as const)("SIMULATED study record keeps the managed reader drawer and keyboard return on P%s",async(page)=>{
    const previous=bridge.call.getMockImplementation()!,navigate=vi.fn();
    const record={...doc,document_id:"journal-navigation",source_id:null,source_revision:null,
      editor_json:{type:"doc",content:[],attrs:{[JOURNEY_NAMESPACE]:{schema:JOURNEY_SCHEMA}}}};
    bridge.call.mockImplementation(async(op,p)=>op==="documents_list"?{documents:[record]}:op==="document_get"?record:previous(op,p));
    function RecordDock(){
      const dock=useSideglassDock();
      return <div ref={dock.bind}>
        <button ref={dock.trigger} hidden={!dock.available} aria-expanded={dock.open} aria-controls={dock.controls} onClick={dock.toggle}>切换资料导航</button>
        <main className="app-center"><SpaceView spaceId="library" uiPageId={page} initialDocumentId={record.document_id}
          onInspect={vi.fn()} onNavigate={vi.fn()} onOpenPage={navigate}/></main>
      </div>;
    }
    render(<RecordDock/>);
    const frame=await screen.findByRole("region",{name:"继续学习记录"});
    if(page==="03"){
      expect(within(frame).queryByRole("heading",{name:"阅读与编辑",level:2})).toBeNull();
      const context=frame.querySelector(".aaos-inline-task-context");
      expect(context).not.toBeNull();
      expect(within(context as HTMLElement).getAllByRole("button",{name:/返回资料库/})).toHaveLength(1);
    }
    // jsdom has no layout. Only provide the two measured widths the actual dock needs.
    for(const node of [frame,frame.closest(".app-center")!])Object.defineProperty(node,"clientWidth",{configurable:true,value:1280});
    fireEvent(window,new Event("resize"));
    const toggle=await screen.findByRole("button",{name:"切换资料导航"});
    expect(frame).toHaveAttribute("data-sideglass-dock-frame","closed");
    fireEvent.click(toggle);
    const rail=within(frame).getByRole("navigation",{name:"资料导航"});
    expect(rail.parentElement).toBe(frame);
    expect(toggle).toHaveAttribute("aria-controls",rail.id);
    expect(frame).toHaveAttribute("data-sideglass-dock-mode","overlay");
    const branch=within(rail).getByRole("button",{name:"阅读与校对"});
    fireEvent.click(branch);
    const back=within(rail).getByRole("button",{name:"返回上一级，阅读与校对"});
    expect(back).toHaveFocus();
    expect(within(rail).getByRole("button",{name:page==="03"?"阅读与编辑":"版本与历史"})).toHaveAttribute("aria-current","page");
    fireEvent.keyDown(back,{key:"Escape"});expect(branch).toHaveFocus();
    fireEvent.keyDown(branch,{key:"Escape"});expect(toggle).toHaveFocus();
    expect(rail).toHaveAttribute("inert");
    expect(rail).toHaveAttribute("aria-hidden","true");
    fireEvent.click(toggle);
    fireEvent.click(within(rail).getByRole("button",{name:"资料与知识"}));
    expect(navigate).toHaveBeenCalledWith("02");
    expect(toggle).toHaveAttribute("aria-expanded","false");
    expect(within(frame).getByRole("alert")).toHaveTextContent("记录已保留");
    expect(bridge.call.mock.calls.some(([op])=>op==="document_draft")).toBe(false);
  });
  it("SIMULATED P03 pins the active source, its trail and the three-part diagnostic receipt",async()=>{
    const original=bridge.call.getMockImplementation()!;
    bridge.call.mockImplementation(async(op:string,p:Record<string,unknown>)=>op==="source_get"?source:original(op,p));
    const trail=vi.fn(), back=vi.fn(), diagnostics=renderHook(useDiagnostics);
    const view=render(<CanonicalLibrarySpace purpose="reader" initialSourceTarget={{...source,originalOnly:true}} onTrail={trail} onLibraryView={vi.fn()} parentReturn={<button className="tide-parent-return" onClick={back}>返回资料库</button>}/>);
    const title=await screen.findByRole("heading",{name:"来源 "+source.original_name});
    expect(title).toHaveAttribute("aria-current","true");
    const page=screen.getByRole("region",{name:"阅读与编辑文档视图"});
    expect(page).toHaveAttribute("data-reader-original-density","confirmed-short");
    expect(await screen.findByLabelText("并排原件正文")).toHaveTextContent("原文样板");
    expect(screen.queryByRole("textbox",{name:"文档草稿"})).not.toBeInTheDocument();
    expect(screen.getByRole("button",{name:"创建可编辑草稿"})).toBeEnabled();
    const context=within(page).getByRole("region",{name:"阅读与编辑工具"});
    expect(within(page).queryByRole("heading",{name:"阅读与编辑",level:2})).toBeNull();
    expect(within(context).getAllByRole("button",{name:"返回资料库"})).toHaveLength(1);
    fireEvent.click(within(context).getByRole("button",{name:"返回资料库"}));expect(back).toHaveBeenCalledOnce();
    expect(context).not.toContainElement(title);
    const rail=within(page).getByRole("navigation",{name:"资料导航"});
    expect(context).not.toContainElement(rail);
    fireEvent.click(within(rail).getByRole("button",{name:"阅读与校对"}));
    expect(within(rail).getByRole("button",{name:"阅读与编辑"})).toHaveAttribute("aria-current","page");
    expect(title).toBeVisible();
    fireEvent.click(within(rail).getByRole("button",{name:"返回上一级，阅读与校对"}));
    expect(context.querySelector("[data-business-glass-frame],.optical-film")).toBeNull();
    expect(page.querySelectorAll(".reader-business-context")).toHaveLength(1);
    expect(title.closest(".p03-original-stage")).not.toBeNull();
    const reader=title.closest(".reader-original-title") as HTMLElement;
    expect(reader.querySelector("details[data-section=anchors]")).toHaveAttribute("tabindex","-1");
    const user=userEvent.setup();
    await user.click(within(reader).getByText("系统与诊断"));
    await user.click(within(reader).getByRole("button",{name:/原件编号与版本详细信息/}));
    expect(diagnostics.result.current.find(row=>row.label==="原件编号与版本详细信息")?.payload)
      .toEqual({source_id:source.source_id,source_revision:source.source_revision,sha256:hash});
    expect(trail).toHaveBeenLastCalledWith([
      expect.objectContaining({label:"来源原件"}),expect.objectContaining({label:source.original_name,detail:"已保存原件"}),
    ]);
    expect(view.container.querySelector(".canonical-sources")).toBeNull();
  });
  it.each([
    ["long bytes","原文样板".repeat(100)],
    ["many short lines",Array.from({length:9},(_,i)=>"原文样板 "+i).join("\n")],
  ])("P03 retains the full original reading surface for verified %s",async(_kind,content)=>{
    const actual=createHash("sha256").update(content).digest("hex");
    const longSource={...source,source_revision:actual,sha256:actual};
    const previous=bridge.call.getMockImplementation()!;
    bridge.call.mockImplementation(async(op:string,payload:Record<string,unknown>)=>{
      if(op==="source_get")return longSource;
      if(op==="source_original")return {source_id:longSource.source_id,name:longSource.original_name,
        media_type:"text/plain",sha256:actual,content_base64:Buffer.from(content).toString("base64")};
      return previous(op,payload);
    });
    render(<CanonicalLibrarySpace purpose="reader" initialSourceTarget={{...longSource,originalOnly:true}}/>);
    const body=await screen.findByLabelText("并排原件正文");
    expect(body.textContent).toBe(content);
    expect(screen.getByRole("region",{name:"阅读与编辑文档视图"})).not.toHaveAttribute("data-reader-original-density");
    expect(screen.queryByRole("textbox",{name:"文档草稿"})).not.toBeInTheDocument();
  });
  it("P03 refuses a changed pinned revision rather than marking the original compact",async()=>{
    const previous=bridge.call.getMockImplementation()!;
    const changed=createHash("sha256").update("修改后的原文").digest("hex");
    bridge.call.mockImplementation(async(op:string,payload:Record<string,unknown>)=>
      op==="source_get"?{...source,source_revision:changed,sha256:changed}:previous(op,payload));
    render(<CanonicalLibrarySpace purpose="reader" initialSourceTarget={{...source,originalOnly:true}}/>);
    expect(await screen.findByText("固定版本不可用，未切换到新版。")).toBeVisible();
    expect(screen.getByRole("region",{name:"阅读与编辑文档视图"})).not.toHaveAttribute("data-reader-original-density");
    expect(screen.queryByLabelText("并排原件正文")).not.toBeInTheDocument();
    expect(bridge.call.mock.calls.some(([op])=>op==="source_original")).toBe(false);
  });
  it("SIMULATED P16 opens import after a cold start with a remembered document and honors explicit export",async()=>{
    const props={spaceId:"exchange" as const,uiPageId:"16",initialDocumentId:doc.document_id,onInspect:vi.fn(),onNavigate:vi.fn()};
    const view=render(<SpaceView {...props}/>);
    expect(await screen.findByRole("button",{name:"原件与转换"})).toHaveAttribute("aria-pressed","true");
    expect(bridge.call.mock.calls.some(([name])=>name==="document_get")).toBe(false);
    view.rerender(<SpaceView {...props} navigation={{spaceId:"exchange",section:"export",sequence:1}}/>);
    await waitFor(()=>expect(screen.getByRole("button",{name:"文档导出"})).toHaveAttribute("aria-pressed","true"));
    expect(bridge.call).toHaveBeenCalledWith("document_get",{document_id:doc.document_id});
    expect(bridge.call.mock.calls.some(([name])=>name==="document_export")).toBe(false);
  });
  it("P20 offers saved-version targets before advanced restore, and keeps a prior fixed read on failure",async()=>{
    const current={...doc,document_id:"version_timeline_test",source_id:null,source_revision:null,title:"版本样本",version:3};
    const oldBody={...current,version:1,content_sha256:"a".repeat(64),text_projection:"历史固定正文"};
    const prev=bridge.call.getMockImplementation()!;
    bridge.call.mockImplementation(async(op,p)=>op==="documents_list"?{documents:[current]}:op==="document_get"?current:op==="document_version"?(p.version===1?oldBody:Promise.reject(new Error("unavailable"))):prev(op,p));
    const inspect=vi.fn();
    render(<CanonicalLibrarySpace purpose="history" initialDocumentId={current.document_id} onInspect={inspect} onLibraryView={vi.fn()}/>);
    await screen.findByRole("heading",{name:"当前保存正文"});
    const rail=within(screen.getByRole("navigation",{name:"资料导航"}));
    fireEvent.click(rail.getByRole("button",{name:"阅读与校对"}));
    expect(rail.getByRole("button",{name:"版本与历史"})).toHaveAttribute("aria-current","page");
    fireEvent.click(rail.getByRole("button",{name:"返回上一级，阅读与校对"}));
    const navigation=screen.getByLabelText("文档版本导航");
    expect(within(navigation).getByText("第 3 版 · 当前已保存")).toBeVisible();
    const advanced=within(navigation).getByText("高级版本定位与恢复").closest("details") as HTMLDetailsElement;
    expect(advanced).not.toBeNull();
    expect(advanced.open).toBe(false);
    // jsdom exposes closed-details descendants in the role tree. Assert that
    // restore is actually gated by the native closed disclosure, never inline.
    expect(within(navigation).getByRole("button",{name:"读取并恢复版本",hidden:true}).closest("details")).toBe(advanced);
    expect(bridge.call.mock.calls.some(([op])=>op==="document_restore")).toBe(false);
    const user=userEvent.setup();
    await user.click(within(navigation).getByRole("button",{name:"只读查看第 1 版"}));
    expect(await screen.findByRole("region",{name:"历史版本详情"})).toHaveTextContent("历史固定正文");
    expect(inspect).toHaveBeenCalledWith(expect.objectContaining({version:"1",identityDetails:expect.objectContaining({document_id:current.document_id,version:1,content_sha256:oldBody.content_sha256})}),{reveal:false});
    await user.click(screen.getByRole("button",{name:"详情"}));
    expect(inspect).toHaveBeenLastCalledWith(expect.objectContaining({version:"3"}),{reveal:true});
    await user.click(within(navigation).getByRole("button",{name:"只读查看第 2 版"}));
    await screen.findByText("历史版本未读取，请重试。");
    expect(screen.getByRole("region",{name:"历史版本详情"})).toHaveTextContent("历史固定正文");
    expect(bridge.call.mock.calls.some(([op])=>op==="document_restore")).toBe(false);
  });
  it("P02 filters only loaded filename formats, retains the filter on return, and keeps original pins distinct",async()=>{
    const ods={...source,source_id:"ods_one",source_revision:"b".repeat(64),sha256:"b".repeat(64),original_name:"同名.ods"};
    const other={...ods,source_id:"ods_two",source_revision:"c".repeat(64),sha256:"c".repeat(64),imported_at:"2026-10-06"};
    const linked={...doc,document_id:"linked_exact",title:"固定表格记录",source_id:ods.source_id,source_revision:ods.source_revision};
    const mismatch={...doc,document_id:"linked_unknown",title:"来源旧版未核对",source_id:ods.source_id,source_revision:"d".repeat(64)};
    const ordinary={...doc,document_id:"ordinary",title:"无原件笔记",source_id:null,source_revision:null};
    const prior=bridge.call.getMockImplementation()!,read=vi.fn(()=>true);
    bridge.call.mockImplementation(async(op,p)=>op==="sources_list"?{sources:[source,ods,other]}:op==="documents_list"?{documents:[linked,mismatch,ordinary],next_cursor:null,snapshot_count:3}:prior(op,p));
    const view=render(<MaterialVisit><CanonicalLibrarySpace purpose="library" onReadSource={read}/></MaterialVisit>);
    const all=await screen.findAllByRole("button",{name:/^打开原件 同名.ods/});expect(all).toHaveLength(2);
    const user=userEvent.setup();await chooseRadix(screen.getByRole("combobox",{name:"已加载原件格式"}),"ODS");
    expect(screen.queryByRole("button",{name:/^打开原件 样板.txt/})).toBeNull();
    expect(screen.getByRole("button",{name:"打开文档 固定表格记录"})).toBeVisible();
    expect(screen.queryByRole("button",{name:"打开文档 来源旧版未核对"})).toBeNull();
    expect(screen.queryByRole("button",{name:"打开文档 无原件笔记"})).toBeNull();
    await user.click(screen.getByRole("button",{name:"打开原件 同名.ods · "+"c".repeat(12)}));
    expect(read).toHaveBeenLastCalledWith({source_id:other.source_id,source_revision:other.source_revision,sha256:other.sha256});
    view.rerender(<MaterialVisit><div>其他页面</div></MaterialVisit>);
    view.rerender(<MaterialVisit><CanonicalLibrarySpace purpose="library" onReadSource={read}/></MaterialVisit>);
    await screen.findByRole("button",{name:"打开文档 固定表格记录"});
    expect(screen.getByRole("combobox",{name:"已加载原件格式"})).toHaveTextContent("ODS");
    expect(screen.queryByRole("button",{name:"打开文档 无原件笔记"})).toBeNull();
    await user.click(screen.getByRole("button",{name:"清除全部筛选"}));
    expect(screen.getByRole("button",{name:"打开文档 无原件笔记"})).toBeVisible();
    expect(bridge.call.mock.calls.some(([op])=>["document_draft","document_create","source_import","reading_place_write"].includes(op))).toBe(false);
  });

  it("P02 no loaded match offers server all-original search without creating or opening another record",async()=>{
    const previous=bridge.call.getMockImplementation()!,read=vi.fn(()=>true);
    const older={...source,source_id:"older-only",original_name:"唯一定向文件.pdf"};
    bridge.call.mockImplementation(async(op,p)=>op==="ui_state_read"?ORIGINAL_TEST_SCOPE:op==="personal_resources_query"?directoryFixture([older],p):previous(op,p));
    render(<MaterialVisit><CanonicalLibrarySpace purpose="library" onReadSource={read}/></MaterialVisit>);
    await screen.findByRole("button",{name:/打开文档/});
    fireEvent.change(screen.getByLabelText("筛选已加载文档标题与来源"),{target:{value:"唯一定向"}});
    fireEvent.click(await screen.findByRole("button",{name:"搜索全部原件"}));
    await screen.findByRole("button",{name:/打开原件 唯一定向文件.pdf/});
    expect(screen.getByLabelText("搜索全部原件")).toHaveValue("唯一定向");
    expect(read).not.toHaveBeenCalled();
    expect(bridge.call.mock.calls.some(([op])=>["source_get","source_original","document_create","source_import"].includes(op))).toBe(false);
  });
  it("P02 combined format no-match presents one scoped explanation and retains full-original search",async()=>{
    const previous=bridge.call.getMockImplementation()!,read=vi.fn(()=>true);
    const ods={...source,source_id:"format-fixture",source_revision:"b".repeat(64),sha256:"b".repeat(64),original_name:"表格.ods"};
    const older={...source,source_id:"older-only-format",original_name:"唯一定向文件.pdf"};
    bridge.call.mockImplementation(async(op,p)=>op==="sources_list"?{sources:[source,ods]}:op==="ui_state_read"?ORIGINAL_TEST_SCOPE:op==="personal_resources_query"?directoryFixture([older],p):previous(op,p));
    render(<MaterialVisit><CanonicalLibrarySpace purpose="library" onReadSource={read}/></MaterialVisit>);
    await screen.findByRole("button",{name:/打开文档/});
    await chooseRadix(screen.getByRole("combobox",{name:"已加载原件格式"}),"ODS");
    fireEvent.change(screen.getByLabelText("筛选已加载文档标题与来源"),{target:{value:"唯一定向"}});
    const action=await screen.findByRole("button",{name:"搜索全部原件"});
    const status=action.closest('[role="status"]');
    expect(status).toHaveTextContent("当前格式与其他筛选条件在已加载资料中未匹配");
    expect(status).toHaveTextContent("全库搜索使用关键词，不沿用此格式筛选");
    expect(screen.queryByText(/已加载资料中未找到同时匹配/)).toBeNull();
    fireEvent.click(action);
    expect(await screen.findByRole("button",{name:/打开原件 唯一定向文件.pdf/})).toBeVisible();
    expect(screen.getByLabelText("搜索全部原件")).toHaveValue("唯一定向");
    expect(read).not.toHaveBeenCalled();
    expect(bridge.call.mock.calls.some(([op])=>["source_get","source_original","document_create","source_import","reading_place_write"].includes(op))).toBe(false);
  });

  it("P02 all-originals view locates the 501st saved original by server search and cursor without replacing loaded document relationships",async()=>{
    const previous=bridge.call.getMockImplementation()!,read=vi.fn(()=>true);
    const digest="d".repeat(64);
    const recent=Array.from({length:500},(_,i)=>({...source,source_id:"recent-all-"+i,source_revision:digest,sha256:digest,original_name:"其他"+i+".pdf"}));
    const older={...source,source_id:"very-old-web",original_name:"早期网页.html"};
    const linked={...doc,document_id:"linked-recent",source_id:recent[0].source_id,source_revision:recent[0].source_revision,title:"关联最近资料"};
    bridge.call.mockImplementation(async(op,p)=>{
      if(op==="sources_list")return {sources:recent};
      if(op==="documents_list")return {documents:[linked],next_cursor:null,snapshot_count:1};
      if(op==="ui_state_read")return ORIGINAL_TEST_SCOPE;
      if(op==="personal_resources_query")return directoryFixture([...recent,older],p);
      return previous(op,p);
    });
    render(<MaterialVisit><CanonicalLibrarySpace purpose="library" onReadSource={read}/></MaterialVisit>);
    await screen.findByRole("button",{name:"打开文档 关联最近资料"});
    const pageHint=screen.getByText(/总览仅显示最近 500 份原件/);
    expect(pageHint).toBeVisible();
    expect(pageHint).toHaveTextContent("资料范围中的「全部原件」");
    const filters=within(screen.getByRole("group",{name:"内容筛选"}));
    fireEvent.click(filters.getByRole("button",{name:"全部原件"}));
    await screen.findByText("第 1 / 21 页 · 已保存 501 份原件");
    expect(screen.queryByText("待核对")).toBeNull();
    const firstPageRows=screen.getAllByRole("button",{name:/打开原件 其他/});
    expect(firstPageRows).toHaveLength(24);
    act(()=>firstPageRows[0].focus());fireEvent.keyDown(firstPageRows[0],{key:"ArrowDown"});expect(firstPageRows[1]).toHaveFocus();
    expect(screen.queryByRole("button",{name:"打开文档 关联最近资料"})).not.toBeInTheDocument();
    expect(screen.queryByLabelText("筛选已加载文档标题与来源")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button",{name:"下一页"}));
    await screen.findByText("第 2 / 21 页 · 已保存 501 份原件");
    expect(bridge.call).toHaveBeenCalledWith("personal_resources_query",expect.objectContaining({body:expect.objectContaining({cursor:"fixture:24",filter:{kind:"source",library:"materials",q:""}})}));
    fireEvent.change(screen.getByLabelText("搜索全部原件"),{target:{value:"早期网页"}});
    fireEvent.click(screen.getByRole("button",{name:"查询原件"}));
    await screen.findByText("第 1 / 1 页 · 匹配 1 份原件");
    fireEvent.click(screen.getByRole("button",{name:/打开原件 早期网页.html/}));
    await waitFor(()=>expect(read).toHaveBeenCalledWith({source_id:older.source_id,source_revision:older.source_revision,sha256:older.sha256}));
    fireEvent.click(filters.getByRole("button",{name:"全部内容"}));
    expect(filters.getByRole("button",{name:"全部内容"})).toHaveAttribute("aria-pressed","true");
    expect(await screen.findByRole("button",{name:"打开文档 关联最近资料"})).toBeVisible();
    expect(screen.getByText(/其他0.pdf/,{selector:".stitch-document-card-copy p"})).toBeVisible();
    fireEvent.click(filters.getByRole("button",{name:"全部原件"}));
    await screen.findByText("第 1 / 1 页 · 匹配 1 份原件");
    expect(screen.getByLabelText("搜索全部原件")).toHaveValue("早期网页");
    expect(bridge.call.mock.calls.some(([op])=>["source_get","source_original","document_create","source_import"].includes(op))).toBe(false);
  });
  it("P02 all-originals opens the actual exact P03 original and linked note beyond the recent source slice, then returns to checked search",async()=>{
    const previous=bridge.call.getMockImplementation()!;
    const recent=Array.from({length:500},(_,i)=>({...source,source_id:"recent-journey-"+i,source_revision:"d".repeat(64),sha256:"d".repeat(64),original_name:"其他"+i+".pdf"}));
    bridge.call.mockImplementation(async(op,p)=>{
      if(op==="sources_list")return {sources:recent};
      if(op==="source_get")return source;
      if(op==="ui_state_read")return ORIGINAL_TEST_SCOPE;
      if(op==="personal_resources_query")return directoryFixture([...recent,source],p);
      return previous(op,p);
    });
    function Journey(){
      const [target,setTarget]=useState<SourceJourneyTarget>();
      return target?<CanonicalLibrarySpace key="reader" purpose="reader" initialSourceTarget={target} onReturnLibrary={()=>setTarget(undefined)}/>
        :<CanonicalLibrarySpace key="library" purpose="library" onReadSource={next=>{setTarget(next);return true;}}/>;
    }
    render(<MaterialVisit><Journey/></MaterialVisit>);
    fireEvent.click(within(screen.getByRole("group",{name:"内容筛选"})).getByRole("button",{name:"全部原件"}));
    await screen.findByText("第 1 / 21 页 · 已保存 501 份原件");
    fireEvent.change(screen.getByLabelText("搜索全部原件"),{target:{value:"样板.txt"}});
    fireEvent.click(screen.getByRole("button",{name:"查询原件"}));
    await screen.findByText("第 1 / 1 页 · 匹配 1 份原件");
    fireEvent.click(screen.getByRole("button",{name:/打开原件 样板.txt/}));
    expect(await screen.findByRole("textbox",{name:"文档草稿"})).toHaveTextContent("已保存笔记");
    const original=screen.getByRole("button",{name:"原件"});
    if(original.getAttribute("aria-pressed")!=="true")fireEvent.click(original);
    expect(await screen.findByLabelText("并排原件正文")).toHaveTextContent("原文样板");
    expect(bridge.call.mock.calls.filter(([op])=>op==="source_get")).toEqual([["source_get",{source_id:source.source_id}]]);
    expect(bridge.call.mock.calls.filter(([op])=>op==="source_original")).toEqual([["source_original",{source_id:source.source_id}]]);
    fireEvent.click(screen.getByRole("button",{name:"返回资料与知识"}));
    await screen.findByText("第 1 / 1 页 · 匹配 1 份原件");
    expect(screen.getByLabelText("搜索全部原件")).toHaveValue("样板.txt");
    const filters=within(screen.getByRole("group",{name:"内容筛选"}));
    expect(filters.getByRole("button",{name:"全部原件"})).toHaveAttribute("aria-pressed","true");
    expect(filters.getByRole("button",{name:"全部内容"})).toHaveAttribute("aria-pressed","false");
    expect(screen.queryByRole("textbox",{name:"文档草稿"})).not.toBeInTheDocument();
  });
  it.each(["scope-change","scope-unavailable"] as const)("P02 all-originals refuses an old directory pin when %s before opening reader",async kind=>{
    const previous=bridge.call.getMockImplementation()!,read=vi.fn(()=>true);
    let refuse=false;
    bridge.call.mockImplementation(async(op,p)=>{
      if(op==="sources_list")return {sources:[source]};
      if(op==="documents_list")return {documents:[],next_cursor:null,snapshot_count:0};
      if(op==="ui_state_read"){
        if(refuse&&kind==="scope-unavailable")throw new Error("scope offline");
        return refuse?{...ORIGINAL_TEST_SCOPE,restore_epoch:"different-epoch"}:ORIGINAL_TEST_SCOPE;
      }
      if(op==="personal_resources_query")return directoryFixture([source],p);
      return previous(op,p);
    });
    const inspect=vi.fn();
    render(<CanonicalLibrarySpace purpose="library" onReadSource={read} onInspect={inspect}/>);
    fireEvent.click(within(screen.getByRole("group",{name:"内容筛选"})).getByRole("button",{name:"全部原件"}));
    const row=await screen.findByRole("button",{name:/打开原件 样板.txt/});
    refuse=true;fireEvent.click(row);
    expect(await screen.findByText(kind==="scope-change"?"工作区已变化，请刷新后重新选择原件。":"暂时无法核对工作区，请刷新后重新选择原件。")).toBeVisible();
    expect(inspect).not.toHaveBeenCalled();
    expect(read).not.toHaveBeenCalled();
    expect(bridge.call.mock.calls.some(([op])=>op==="source_get"||op==="source_original")).toBe(false);
  });

  it.each(["scope-change","scope-unavailable"] as const)("P02 all-originals checks the workspace before revealing details on %s",async kind=>{
    const read=vi.fn(()=>true),inspect=vi.fn();
    let refuse=false;
    bridge.call.mockImplementation(async(op,p)=>{
      if(op==="sources_list")return {sources:[]};
      if(op==="documents_list")return {documents:[],next_cursor:null,snapshot_count:0};
      if(op==="ui_state_read"){
        if(refuse&&kind==="scope-unavailable")throw new Error("scope offline");
        return refuse?{...ORIGINAL_TEST_SCOPE,restore_epoch:"restored"}:ORIGINAL_TEST_SCOPE;
      }
      if(op==="personal_resources_query")return directoryFixture([source],p);
      throw new Error("unexpected operation "+op);
    });
    render(<CanonicalLibrarySpace purpose="library" onReadSource={read} onInspect={inspect}/>);
    fireEvent.click(within(screen.getByRole("group",{name:"内容筛选"})).getByRole("button",{name:"全部原件"}));
    const title=await screen.findByRole("button",{name:/查看原件详情 样板.txt/});
    refuse=true;fireEvent.click(title);
    await screen.findByText(kind==="scope-change"?"工作区已变化，请刷新后重新选择原件。":"暂时无法核对工作区，请刷新后重新选择原件。");
    expect(inspect).not.toHaveBeenCalled();
    expect(read).not.toHaveBeenCalled();
    expect(bridge.call.mock.calls.some(([op])=>op==="source_get"||op==="source_original")).toBe(false);
  });

  it("P02 all-originals treats a denied catalogue row as unconfirmed, never as an empty or readable source",async()=>{
    const previous=bridge.call.getMockImplementation()!,read=vi.fn(()=>true);
    bridge.call.mockImplementation(async(op,p)=>{
      if(op==="sources_list")return {sources:[source]};
      if(op==="documents_list")return {documents:[],next_cursor:null,snapshot_count:0};
      if(op==="ui_state_read")return ORIGINAL_TEST_SCOPE;
      if(op==="personal_resources_query"){
        const page=directoryFixture([source],p);
        return {...page,items:page.items.map(item=>({...item,permissions:{read:false,organize:false}}))};
      }
      return previous(op,p);
    });
    const inspect=vi.fn();
    render(<CanonicalLibrarySpace purpose="library" onReadSource={read} onInspect={inspect}/>);
    fireEvent.click(within(screen.getByRole("group",{name:"内容筛选"})).getByRole("button",{name:"全部原件"}));
    await screen.findByText(/原件目录未确认/);
    expect(screen.queryByRole("button",{name:/打开原件 样板.txt/})).not.toBeInTheDocument();
    expect(screen.queryByRole("button",{name:/查看原件详情 样板.txt/})).not.toBeInTheDocument();
    expect(inspect).not.toHaveBeenCalled();
    expect(screen.queryByText("资料库还没有保存原件。可先导入原件。")).not.toBeInTheDocument();
    expect(read).not.toHaveBeenCalled();
  });
  it("P02 all-originals drops a parked directory and observes the new scope on return",async()=>{
    const previous=bridge.call.getMockImplementation()!,read=vi.fn(()=>true);
    let scope={...ORIGINAL_TEST_SCOPE};
    const second={...source,source_id:"second-workspace-source",original_name:"当前新工作区.pdf"};
    bridge.call.mockImplementation(async(op,p)=>{
      if(op==="sources_list")return {sources:[source]};
      if(op==="documents_list")return {documents:[],next_cursor:null,snapshot_count:0};
      if(op==="ui_state_read")return scope;
      if(op==="personal_resources_query")return directoryFixture(scope.restore_epoch===ORIGINAL_TEST_SCOPE.restore_epoch?[source]:[second],p);
      return previous(op,p);
    });
    const view=render(<CanonicalLibrarySpace purpose="library" originalDirectoryActive onReadSource={read}/>);
    fireEvent.click(within(screen.getByRole("group",{name:"内容筛选"})).getByRole("button",{name:"全部原件"}));
    await screen.findByRole("button",{name:/打开原件 样板.txt/});
    view.rerender(<CanonicalLibrarySpace purpose="library" originalDirectoryActive={false} onReadSource={read}/>);
    expect(screen.queryByRole("button",{name:/打开原件 样板.txt/})).not.toBeInTheDocument();
    scope={...scope,restore_epoch:"new-workspace-epoch"};
    view.rerender(<CanonicalLibrarySpace purpose="library" originalDirectoryActive onReadSource={read}/>);
    expect(await screen.findByRole("button",{name:/打开原件 当前新工作区.pdf/})).toBeVisible();
    expect(screen.queryByRole("button",{name:/打开原件 样板.txt/})).not.toBeInTheDocument();
    expect(read).not.toHaveBeenCalled();
  });

  it("SIMULATED: a verified first original explains conversion, ordinary notes and where they are saved", async () => {
    const previous=bridge.call.getMockImplementation()!;
    bridge.call.mockImplementation(async(op:string,payload:Record<string,unknown>)=>op==="documents_list"?{documents:[]}:previous(op,payload));
    render(<CanonicalLibrarySpace purpose="reader" initialSourceTarget={{source_id:source.source_id,source_revision:hash,sha256:hash}}/>);
    await screen.findByRole("button",{name:"创建可编辑草稿"});
    expect(screen.getByText(/需要提取文字时，点“解析原件并整理为知识候选”/)).toHaveTextContent("草稿保存在本地知识库");
    expect(screen.getByRole("button",{name:"解析原件并整理为知识候选"})).toBeEnabled();
    expect(bridge.call.mock.calls.some(([op])=>op==="document_create"||op==="job_enqueue")).toBe(false);
    expect(screen.getByRole("region",{name:"阅读与编辑文档视图"})).not.toHaveAttribute("data-reader-layout");
  });
  it("SIMULATED: formal reader keeps one library return, readable original bytes and on-demand diagnostics",async()=>{
    const previous=bridge.call.getMockImplementation()!;
    bridge.call.mockImplementation(async(op:string,payload:Record<string,unknown>)=>op==="documents_list"?{documents:[]}:previous(op,payload));
    const parent=vi.fn(),local=vi.fn();
    render(<CanonicalLibrarySpace purpose="reader" parentReturn={<button onClick={parent}>返回资料库</button>} onReturnLibrary={local} initialSourceTarget={{source_id:source.source_id,source_revision:hash,sha256:hash}}/>);
    const reader=await screen.findByLabelText("并排原件正文");
    expect(reader.firstChild?.nodeType).toBe(Node.TEXT_NODE);
    expect(reader).toHaveTextContent("原文样板");
    expect(reader.closest(".p03-original-stage")).toHaveAttribute("data-glass-surface","pane");
    expect(screen.getAllByRole("button",{name:"返回资料库"})).toHaveLength(1);
    expect(screen.queryByRole("button",{name:"返回资料与知识"})).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button",{name:"返回资料库"}));
    expect(parent).toHaveBeenCalledOnce();expect(local).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("系统与诊断"));
    expect(screen.getByRole("button",{name:"刷新资料列表"})).toBeEnabled();
    expect(bridge.call.mock.calls.some(([op])=>["document_create","job_enqueue"].includes(op))).toBe(false);
  });
  it("SIMULATED: an independent reader still returns to its library and the originating course separately",async()=>{
    const previous=bridge.call.getMockImplementation()!;
    bridge.call.mockImplementation(async(op:string,payload:Record<string,unknown>)=>op==="documents_list"?{documents:[]}:previous(op,payload));
    const local=vi.fn(),course=vi.fn();
    render(<CanonicalLibrarySpace purpose="reader" onReturnLibrary={local} onReturnToCourse={course} initialSourceTarget={{source_id:source.source_id,source_revision:hash,sha256:hash}}/>);
    await screen.findByRole("button",{name:"创建可编辑草稿"});
    fireEvent.click(screen.getByRole("button",{name:"返回资料与知识"}));
    fireEvent.click(screen.getByRole("button",{name:"返回同一课时"}));
    expect(local).toHaveBeenCalledOnce();expect(course).toHaveBeenCalledOnce();
  });
  it("keeps original order, milliseconds and literal text, and falls back for incomplete SRT",()=>{
    const cue="1\r\n00:00:03,025 --> 00:00:06,100\r\n<原文>\r\n第二行";
    expect(subRipRows(cue)).toEqual([{start:3025,end:6100,label:"00:00:03.025 – 00:00:06.100",text:"<原文>\n第二行"}]);
    expect(subRipRows(cue+"\n\n2\n损坏的时间\n保留我")).toBeNull();
    expect(subRipRows(cue.replace("03,025","07,000"))).toBeNull();
    expect(subRipRows(cue.replace("03,025","63,025"))).toBeNull();
    expect(subRipRows(cue+"\n2\n00:00:08,000 --> 00:00:09,000\n失去分隔")).toBeNull();
  });

  it.each([["srt", false], ["vtt", false], ["srt", true], ["vtt", true]] as const)(
    "SIMULATED: reopens a saved %s cue without a linked note (projection only: %s)", async (extension, offline) => {
    const quote = "轨道🌒";
    const text = quote + "\n" + quote + "\n";
    const bytes = Buffer.from(extension === "srt"
      ? "1\n00:00:01,000 --> 00:00:03,000\n轨道🌒\n\n2\n00:00:02,500 --> 00:00:04,500\n轨道🌒\n"
      : "WEBVTT\n\n00:01.000 --> 00:03.000\n轨道🌒\n\n00:02.500 --> 00:04.500\n轨道🌒\n");
    const revision = createHash("sha256").update(bytes).digest("hex");
    const file = {...source, source_revision: revision, sha256: revision, original_name: "轨道." + extension};
    const loss = JSON.stringify({params: {worker_structure: [1000, 2500].map((offset_ms, i) => ({
      kind: "cue", path: ["cue-" + (i + 1)], offset_ms, duration_ms: 2000, char_start: i * 4, char_end: i * 4 + 3,
    }))}});
    const sha = (value: string) => createHash("sha256").update(value).digest("hex");
    const job = {job_id: "job", attempt: 1, input_ref: source.source_id, state: "succeeded", kind: "subtitles"};
    const position = JSON.stringify({type: "time", job_id: job.job_id, attempt: 1, cue_index: 1, start_ms: 2500,
      end_ms: 4500, checksum: sha(quote), result_sha256: sha(loss)});
    const anchor = {anchor_id: "second", source_id: file.source_id, source_revision: revision, position, location_status: "located"};
    let current = true;
    let damaged = false;
    const metadata = (kind: string, content: string) => ({kind, sha256: sha(content), byte_length: Buffer.byteLength(content)});
    bridge.call.mockImplementation(async (op: string, payload: Record<string, unknown>) => {
      switch (op) {
        case "documents_list": return {documents: []};
        case "sources_list": return {sources: [file]};
        case "source_original": return {source_id: file.source_id, name: file.original_name, media_type: extension === "srt" ? "application/x-subrip" : "text/vtt",
          sha256: revision, content_base64: bytes.toString("base64")};
        case "anchors_list": return {anchors: [anchor]};
        case "anchor_resolve": return {...anchor, status: current ? "CURRENT" : "STALE",
          scope: "locator_provenance_only", current_source_revision: revision};
        case "jobs_get": if (offline) throw new Error("runtime unavailable"); return job;
        case "source_job_transform": return {source_id: file.source_id, job_id: job.job_id, content: text, raw_sha256: revision,
          ...(offline ? {subtitle_readback: {job, text_metadata: metadata("text", damaged ? "wrong" : text),
            loss_report: {content: loss, metadata: metadata("loss_report", loss)}}} : {})};
        case "job_output": {
          const content = payload.kind === "text" ? text : loss;
          return {content, metadata: {kind: payload.kind, sha256: sha(content), byte_length: Buffer.byteLength(content)}};
        }
        default: throw new Error(op);
      }
    });
    render(<CanonicalLibrarySpace purpose="reader" initialSourceTarget={file}/>);
    await screen.findByRole("button", {name: "创建可编辑草稿"});
    expect(screen.getByLabelText("并排原件正文").textContent).toBe(bytes.toString("utf8"));
    if(extension==="srt"){
      const rows=screen.getByRole("list",{name:"字幕正文"});
      expect(screen.getByLabelText("字幕定位索引")).toHaveAttribute("data-glass-surface","sidebar");
      const page=screen.getByRole("region",{name:"阅读与编辑文档视图"});
      expect(within(page).queryByRole("heading",{name:"阅读与编辑",level:2})).toBeNull();
      expect(within(page).queryByRole("region",{name:"阅读与编辑工具"})).toBeNull();
      expect(screen.getByLabelText("字幕定位索引")).toBeVisible();
      expect(within(rows).getAllByRole("listitem")).toHaveLength(2);
      expect(screen.queryByRole("region",{name:"已定位字幕段"})).toBeNull();
      fireEvent.click(screen.getByRole("button",{name:"原始文本"}));
      expect(screen.getByLabelText("并排原件正文")).toBeVisible();
      expect(screen.queryByRole("list",{name:"字幕正文"})).toBeNull();
    }
    const link = screen.getByRole("button", {name: "字幕 2 · 00:00:02.500 – 00:00:04.500"});
    expect(bridge.call.mock.calls.some(([op]) => op === "job_output")).toBe(false);
    // jsdom has no layout or hit testing. Supply each independently so a
    // verified current anchor alone cannot produce a visual success notice.
    const rects = Object.getOwnPropertyDescriptor(Range.prototype, "getClientRects");
    const hit = Object.getOwnPropertyDescriptor(document, "elementFromPoint");
    onTestFinished(() => {
      if (rects) Object.defineProperty(Range.prototype, "getClientRects", rects);
      else Reflect.deleteProperty(Range.prototype, "getClientRects");
      if (hit) Object.defineProperty(document, "elementFromPoint", hit);
      else Reflect.deleteProperty(document, "elementFromPoint");
    });
    Object.defineProperty(Range.prototype, "getClientRects", {configurable:true, value:()=>[new DOMRect(25,30,80,18)]});
    Object.defineProperty(document, "elementFromPoint", {configurable:true, value:()=>document.querySelector('[aria-label="已定位字幕段"] mark')});
    fireEvent.click(link);
    const excerpt = await screen.findByRole("region", {name: "已定位字幕段"});
    expect(excerpt).toHaveFocus();
    expect(link).toHaveAttribute("aria-current", "location");
    expect(screen.getByLabelText("并排原件正文")).toHaveAttribute("data-subtitles", "true");
    expect(excerpt.querySelector("mark")).toHaveTextContent(quote);
    expect(excerpt).toHaveTextContent("字幕 2 · 00:00:02.500 – 00:00:04.500");
    expect(await screen.findByText(/已定位到原字幕/)).toBeVisible();
    if (offline) {
      Object.defineProperty(document, "elementFromPoint", {configurable:true, value:()=>document.body});
      link.focus();
      fireEvent.click(link);
      expect(await screen.findByText(/尚未确认高亮可见/)).toBeVisible();
      expect(screen.queryByText(/已定位到原字幕/)).toBeNull();
      expect(link).toHaveFocus();
      damaged = true;
      fireEvent.click(link);
      await screen.findByText(/字幕时间段未通过核验/);
      expect(screen.queryByRole("region", {name: "已定位字幕段"})).toBeNull();
      expect(bridge.call.mock.calls.some(([op]) => op === "job_output")).toBe(false);
    }
    current = false;
    fireEvent.click(link);
    await screen.findByText(/引用定位未通过当前核验/);
    expect(link).not.toHaveAttribute("aria-current");
    expect(screen.queryByRole("region", {name: "已定位字幕段"})).not.toBeInTheDocument();
    expect(bridge.call.mock.calls.filter(([op]) => op === "jobs_get")).toHaveLength(offline ? 0 : 1);
    expect(bridge.call.mock.calls.some(([op]) => ["document_create","anchor_create","job_execute"].includes(op))).toBe(false);
  });
  it.each([
    ["reader", Buffer.from([0xff, 0xfe, 0x31, 0]), "无法按 UTF-8 读取字幕"],
    ["reader", Buffer.from("1\0\n"), "字幕中包含二进制控制字符"],
    ["reader", Buffer.alloc(1024 * 1024 + 1, 65), "字幕超过 1 MiB"],
    ["linked", Buffer.from("\uFEFF7\r\n00:00:01,000 --> 00:00:03,000\r\n<i>相位 &amp; 周期</i>\r\n"), null],
  ] as const)("SIMULATED: safely previews verified SRT bytes in %s (case %#)", async (mode, bytes, error) => {
    const revision = createHash("sha256").update(bytes).digest("hex");
    const file = {...source, original_name: "相位.srt", source_revision: revision, sha256: revision};
    const linked = {...doc, source_revision: revision};
    const previous = bridge.call.getMockImplementation()!;
    bridge.call.mockImplementation(async (op: string, payload: Record<string, unknown>) => {
      switch (op) {
        case "sources_list": return {sources: [file]};
        case "documents_list": return {documents: mode === "linked" ? [linked] : []};
        case "document_get": return linked;
        case "source_original": return {source_id: file.source_id, name: file.original_name, media_type: "application/x-subrip",
          sha256: revision, content_base64: bytes.toString("base64")};
        default: return previous(op, payload);
      }
    });
    render(mode === "linked" ? <CanonicalLibrarySpace purpose="reader" initialDocumentId={linked.document_id}/>
      : <CanonicalLibrarySpace purpose="reader" initialSourceTarget={file}/>);
    if (error) {
      await screen.findByText(new RegExp(error));
      expect(screen.queryByLabelText("并排原件正文")).toBeNull();
    } else {
      fireEvent.click(await screen.findByRole("button", {name: "原件"}));
      const preview = await screen.findByLabelText("并排原件正文");
      expect(preview.textContent).toBe(bytes.toString("utf8").slice(1));
      expect(preview.childElementCount).toBe(0);
    }
    expect(bridge.call.mock.calls.some(([op]) => ["job_enqueue", "job_execute", "anchor_create"].includes(op))).toBe(false);
  });
  it("seeks to the persisted video tail and actual frame from the ordinary reader without playing or creating an anchor", async () => {
    const videoSource = { ...source, original_name: "fixed-colors-with-speech.mp4" };
    const tail = { start_ms: 8560, end_ms: 11760, text: "The blue circle contains seven notes." };
    const job = { job_id: "saved-video", kind: "video", input_ref: videoSource.source_id, state: "succeeded", attempt: 1 };
    const outputs: Record<string, string> = {
      text: tail.text,
      document_structure: "[]",
      loss_report: JSON.stringify({ params: {
        asr: { params: { cue_duration_tolerance_ms: 400 } },
        worker_output: { duration_ms: 11735, cues: [tail], visual_results: [{
          state: "succeeded", source_sha256: hash, frame_sha256: "c".repeat(64),
          timing_precision: "container_pts", actual_pts_ms: 4000, sampling_seek_requested_ms: 3911,
          description: "A blue circle.",
        }] },
      } }),
    };
    const previous = bridge.call.getMockImplementation()!;
    bridge.call.mockImplementation(async (op: string, payload: Record<string, unknown>) => {
      switch (op) {
        case "sources_list": return { sources: [videoSource] };
        case "documents_list": return { documents: [] };
        case "source_original": return { ...await previous(op, payload), name: videoSource.original_name, media_type: "video/mp4" };
        case "source_jobs": return { source_id: videoSource.source_id, jobs: [job] };
        case "jobs_get": return { ...job, request_id: "saved-video-request" };
        case "job_output": {
          const kind = String(payload.kind);
          const content = outputs[kind];
          return { content, metadata: { kind, sha256: createHash("sha256").update(content).digest("hex"), byte_length: Buffer.byteLength(content) } };
        }
        case "job_quality": return { job_id: job.job_id };
        case "source_job_transform": return { source_id: videoSource.source_id, job_id: job.job_id, transform_id: 1, raw_sha256: hash, content: tail.text };
        case "capabilities_list": return {};
        default: return previous(op, payload);
      }
    });
    vi.stubGlobal("URL", Object.assign(class extends URL {}, {
      createObjectURL: () => "blob:fixed-video-fixture",
      revokeObjectURL: vi.fn(),
    }));
    const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    const view = render(<CanonicalLibrarySpace purpose="reader" initialSourceTarget={{ source_id: videoSource.source_id, source_revision: hash, sha256: hash }}/>);
    try {
      const video = await screen.findByLabelText<HTMLVideoElement>("视频原件");
      Object.defineProperties(video, { readyState: { value: 1 }, duration: { value: 11.735 } });
      fireEvent.loadedMetadata(video);
      const user = userEvent.setup();
      await user.click(screen.getByRole("button", { name: "解析原件并整理为知识候选" }));
      const row = within(await screen.findByRole("row", { name: /8\.560–11\.760/ }));
      expect(row.getByText(tail.text)).toBeInTheDocument();
      expect(row.getByText("结束时间超出媒体时长，无法建立固定时间引用。")).toBeInTheDocument();
      expect(row.queryByRole("button", { name: "引用时间段" })).not.toBeInTheDocument();
      expect(video.currentTime).toBe(0);
      await user.click(row.getByRole("button", { name: "定位到媒体时间" }));
      expect(video.currentTime).toBeCloseTo(8.56, 3);
      await user.click(screen.getByRole("button", { name: "定位到第 1 帧" }));
      expect(video.currentTime).toBeCloseTo(4, 3);
      expect(video.paused).toBe(true);
      expect(play).not.toHaveBeenCalled();
      expect(bridge.call.mock.calls.some(([op]) => op === "anchor_create")).toBe(false);
      expect(bridge.call.mock.calls.some(([op]) => op === "job_enqueue" || op === "job_execute")).toBe(false);
    } finally {
      view.unmount();
      play.mockRestore();
      vi.unstubAllGlobals();
    }
  });
  it.each(["reader","history"] as const)("SIMULATED: %s shows one empty action group and retains the saved-document landmark", async purpose => {
    const previous=bridge.call.getMockImplementation()!;
    bridge.call.mockImplementation(async(op:string,payload:Record<string,unknown>)=>op==="documents_list"?{documents:[]}:op==="sources_list"?{sources:[]}:previous(op,payload));
    render(<CanonicalLibrarySpace purpose={purpose} onOpenImport={vi.fn()}/>);
    expect(await screen.findByRole("button",{name:"导入第一份资料"})).toBeEnabled();
    expect(screen.getByRole("heading",{name:"还没有可编辑的文档"})).toBeVisible();
    expect(screen.getByRole("button",{name:"新建原创笔记"})).toBeEnabled();
    expect(screen.getByRole("navigation",{name:"已保存文档"})).toBeInTheDocument();
    expect(screen.getByRole("region",{name:/可滚动(历史文档|阅读资料)/})).toHaveAttribute("tabindex","-1");
    if(purpose==="history")expect(screen.getByRole("region",{name:"文档版本导航"})).toHaveTextContent("保存笔记后");
    expect(screen.queryByText("暂无已保存文档，可以新建原创笔记。")).toBeNull();
  });

  it("offers a standalone fixed original in the direct reader without requiring a document or conversion", async () => {
    const previous=bridge.call.getMockImplementation()!,read=vi.fn(()=>true);
    bridge.call.mockImplementation(async(op:string,payload:Record<string,unknown>)=>op==="documents_list"?{documents:[]}:previous(op,payload));
    render(<CanonicalLibrarySpace purpose="reader" onReadSource={read} onOpenImport={vi.fn()}/>);
    const original=await screen.findByRole("button",{name:"打开原件 样板.txt · "+hash.slice(0,12)});
    expect(screen.getByRole("heading",{name:"选择原件阅读"})).toBeVisible();
    expect(screen.queryByRole("heading",{name:"阅读与编辑",level:2})).toBeNull();
    expect(screen.getByRole("heading",{name:"选择原件阅读"}).closest(".stitch-reader-empty")).not.toBeNull();
    expect(screen.queryByRole("region",{name:"阅读与编辑工具"})).toBeNull();
    expect(screen.queryByRole("heading",{name:"还没有可编辑的文档"})).toBeNull();
    fireEvent.click(original);
    expect(read).toHaveBeenCalledWith({source_id:source.source_id,source_revision:hash,sha256:hash,originalOnly:true});
    expect(bridge.call.mock.calls.some(([op])=>["document_create","job_enqueue","anchor_create","reading_place_write"].includes(op))).toBe(false);
  });
  it("offers both saved documents and originals in direct reader but leaves the history document chooser unchanged", async () => {
    const read=vi.fn(()=>true);
    const view=render(<CanonicalLibrarySpace purpose="reader" onReadSource={read}/>);
    expect(await screen.findByRole("button",{name:"打开文档 "+source.original_name})).toBeVisible();
    expect(await screen.findByRole("button",{name:"打开原件 样板.txt · "+hash.slice(0,12)})).toBeVisible();
    expect(screen.getByRole("heading",{name:"选择阅读内容"})).toBeVisible();
    view.unmount();
    render(<CanonicalLibrarySpace purpose="history" onReadSource={read}/>);
    expect(await screen.findByRole("heading",{name:"选择已保存文档"})).toBeVisible();
    expect(screen.queryByRole("button",{name:"打开原件 样板.txt · "+hash.slice(0,12)})).toBeNull();
    expect(read).not.toHaveBeenCalled();
  });

  it.each([
    ["complete short list",1,null,1,true],
    ["short page with next cursor",4,"more",1,false],
    ["missing snapshot count",undefined,null,1,false],
    ["incomplete snapshot",9,null,1,false],
    ["complete larger list",5,null,5,false],
  ] as const)("only compacts P03 chooser for %s",async(_name,snapshot,cursor,count,compact)=>{
    const previous=bridge.call.getMockImplementation()!;
    const docs=Array.from({length:count},(_,index)=>({...doc,document_id:`choice_${index}`,title:`Choice ${index}`}));
    bridge.call.mockImplementation(async(op:string,payload:Record<string,unknown>)=>op==="documents_list"?{
      documents:docs,next_cursor:cursor,...(snapshot!==undefined?{snapshot_count:snapshot}:{})
    }:previous(op,payload));
    const view=render(<CanonicalLibrarySpace purpose="reader" onReadSource={()=>true}/>);
    await screen.findByRole("button",{name:"打开文档 Choice 0"});
    const root=view.container.querySelector('.stitch-reader-page[data-stitch-library="reader"]')!;
    expect(root.hasAttribute("data-reader-choice-complete")).toBe(snapshot===count&&!cursor);
    if(compact)expect(root).toHaveAttribute("data-reader-choice-density","confirmed-short");
    else expect(root).not.toHaveAttribute("data-reader-choice-density");
    if(cursor)expect(screen.getByRole("button",{name:"加载更多文档"})).toBeEnabled();
    // The true choice list remains its original scroll region and all its real controls.
    expect(screen.getByRole("region",{name:"可滚动阅读资料"})).toContainElement(screen.getByRole("button",{name:"打开文档 Choice 0"}));
  });
  it("never marks a selected fixed-version document as a compact chooser",async()=>{
    const previous=bridge.call.getMockImplementation()!;
    bridge.call.mockImplementation(async(op:string,payload:Record<string,unknown>)=>op==="documents_list"?{documents:[doc],next_cursor:null,snapshot_count:1}:previous(op,payload));
    const view=render(<CanonicalLibrarySpace purpose="reader" initialDocumentId={doc.document_id} onReadSource={()=>true}/>);
    await waitFor(()=>expect(view.container.querySelector(".stitch-reader-workspace")).not.toBeNull());
    expect(view.container.querySelector('.stitch-reader-page[data-stitch-library="reader"]')).not.toHaveAttribute("data-reader-choice-density");
    expect(view.container.querySelector(".stitch-reader-empty")).toBeNull();
  });

  it.each([
    ["complete short history",4,null,4,true],
    ["short page with next cursor",4,"more",1,false],
    ["missing snapshot count",undefined,null,1,false],
    ["incomplete snapshot",9,null,1,false],
    ["complete larger history",5,null,5,false],
  ] as const)("only compacts P20 chooser for %s",async(_name,snapshot,cursor,count,compact)=>{
    const previous=bridge.call.getMockImplementation()!;
    const docs=Array.from({length:count},(_,index)=>({...doc,document_id:`history_choice_${index}`,title:`History Choice ${index}`}));
    bridge.call.mockImplementation(async(op:string,payload:Record<string,unknown>)=>op==="documents_list"?{
      documents:docs,next_cursor:cursor,...(snapshot!==undefined?{snapshot_count:snapshot}:{})
    }:previous(op,payload));
    const view=render(<CanonicalLibrarySpace purpose="history"/>);
    const first=await screen.findByRole("button",{name:"查看版本历史 History Choice 0"});
    const root=view.container.querySelector('.stitch-reader-page[data-stitch-library="history"]')!;
    expect(root.hasAttribute("data-reader-choice-complete")).toBe(snapshot===count&&!cursor);
    if(compact)expect(root).toHaveAttribute("data-reader-choice-density","confirmed-short");
    else expect(root).not.toHaveAttribute("data-reader-choice-density");
    if(cursor)expect(screen.getByRole("button",{name:"加载更多文档"})).toBeEnabled();
    expect(screen.getByRole("region",{name:"可滚动历史文档"})).toContainElement(first);
  });
  it("never marks selected P20 history as a compact chooser",async()=>{
    const previous=bridge.call.getMockImplementation()!;
    bridge.call.mockImplementation(async(op:string,payload:Record<string,unknown>)=>op==="documents_list"?{documents:[doc],next_cursor:null,snapshot_count:1}:previous(op,payload));
    const view=render(<CanonicalLibrarySpace purpose="history" initialDocumentId={doc.document_id}/>);
    await waitFor(()=>expect(view.container.querySelector(".stitch-reader-workspace")).not.toBeNull());
    expect(view.container.querySelector('.stitch-reader-page[data-stitch-library="history"]')).not.toHaveAttribute("data-reader-choice-density");
    expect(view.container.querySelector(".stitch-reader-empty")).toBeNull();
  });
  it("does not compact P20 while refreshing or after a failed document-list refresh",async()=>{
    const previous=bridge.call.getMockImplementation()!;let refresh=false,rejectRefresh:(error:Error)=>void=()=>{};
    bridge.call.mockImplementation(async(op:string,payload:Record<string,unknown>)=>{
      if(op==="documents_list"){
        if(refresh)return new Promise((_resolve,reject)=>{rejectRefresh=reject;});
        return {documents:[doc],next_cursor:null,snapshot_count:1};
      }
      return previous(op,payload);
    });
    const view=render(<CanonicalLibrarySpace purpose="history"/>);
    const root=()=>view.container.querySelector('.stitch-reader-page[data-stitch-library="history"]');
    await waitFor(()=>expect(root()).toHaveAttribute("data-reader-choice-density","confirmed-short"));
    refresh=true;fireEvent.click(screen.getByRole("button",{name:"刷新资料列表"}));
    await waitFor(()=>expect(root()).not.toHaveAttribute("data-reader-choice-density"));
    await act(async()=>{rejectRefresh(new Error("History refresh failed"));});
    await waitFor(()=>expect(screen.getByRole("alert")).toBeInTheDocument());
    expect(root()).not.toHaveAttribute("data-reader-choice-density");
  });
  it("does not compact a P20 chooser while an existing library filter is active",async()=>{
    const previous=bridge.call.getMockImplementation()!;
    bridge.call.mockImplementation(async(op:string,payload:Record<string,unknown>)=>op==="documents_list"?{documents:[doc],next_cursor:null,snapshot_count:1}:previous(op,payload));
    const view=render(<CanonicalLibrarySpace purpose="library"/>);
    const search=await screen.findByRole("searchbox",{name:"筛选已加载文档标题与来源"});
    fireEvent.change(search,{target:{value:"样板"}});
    expect(search).toHaveValue("样板");
    view.rerender(<CanonicalLibrarySpace purpose="history"/>);
    await screen.findByRole("heading",{name:"文档历史",level:2});
    expect(view.container.querySelector('.stitch-reader-page[data-stitch-library="history"]')).not.toHaveAttribute("data-reader-choice-density");
  });

  it.each(["archeaxis_imported_course_position","archeaxis_scene_position","unknown-scene-version"] as const)("opens a reserved course position (%s) by envelope identity read-only without creating a false draft",async(namespace)=>{
    const previous=bridge.call.getMockImplementation()!,route=vi.fn(),dirty=vi.fn();
    const position={...doc,document_id:"position_record",title:"普通名称不用于分类",source_id:null,source_revision:null,editor_json:{type:"doc",content:[],attrs:namespace==="archeaxis_imported_course_position"?{archeaxis_imported_course_position:{schema:"archeaxis.imported-course-position/v1",workspace_id:"workspace",course:{document_id:"course",version:1,content_sha256:hash},scene_order:1,learning_evidence:"NONE"}}:{archeaxis_scene_position:{schema:namespace==="unknown-scene-version"?"archeaxis.scene-position/v999":"archeaxis.scene-position/v1",workspace_id:"workspace",scene:{document_id:"scene",version:1,content_sha256:hash},step:1,learning_evidence:"NONE"}}},text_projection:""};
    bridge.call.mockImplementation(async(op:string,payload:Record<string,unknown>)=>op==="documents_list"?{documents:[position]}:op==="document_get"&&payload.document_id===position.document_id?position:previous(op,payload));
    render(<CanonicalLibrarySpace purpose="reader" initialDocumentId={position.document_id} onLibraryView={route} onDirtyChange={dirty}/>);
    const view=await screen.findByRole("region",{name:"课程阅读位置记录"});
    expect(view).toContainElement(screen.getByRole("button",{name:"前往学习路径"}));
    expect(screen.queryByRole("textbox",{name:"文档草稿"})).toBeNull();
    fireEvent.click(screen.getByRole("button",{name:"前往学习路径"}));expect(route).toHaveBeenCalledWith("06");
    expect(bridge.call.mock.calls.some(([op])=>op==="document_draft")).toBe(false);
    expect(dirty).not.toHaveBeenCalledWith(true);
  });
  it.each(["valid","unknown"] as const)("routes an AI asset envelope (%s) to fixed read-only content and its owner, never the generic editor",async(kind)=>{
    const previous=bridge.call.getMockImplementation()!,route=vi.fn(),dirty=vi.fn();
    const value={schema:kind==="valid"?"archeaxis.ai-asset/v1":"archeaxis.ai-asset/v999",kind:"memory",content:"候选内容",purpose:"候选用途",scope:[],provenance:[],expires_at:null,state:"candidate",members:[],conflicts:[],revises:null,review:null,source_payload:{opaque:"preserve"}};
    const asset={...doc,document_id:"asset_record",title:"普通名称不用于分类",source_id:null,source_revision:null,editor_json:{type:"doc",content:[],attrs:{archeaxis_ai_asset:value}},text_projection:""};
    bridge.call.mockImplementation(async(op:string,payload:Record<string,unknown>)=>op==="documents_list"?{documents:[asset]}:op==="document_get"&&payload.document_id===asset.document_id?asset:previous(op,payload));
    render(<CanonicalLibrarySpace purpose="reader" initialDocumentId={asset.document_id} onLibraryView={route} onDirtyChange={dirty}/>);
    const view=await screen.findByRole("region",{name:"AI 资产固定版本记录"});
    if(kind==="valid"){expect(view).toHaveTextContent("候选用途");expect(view).toHaveTextContent("候选内容");}
    else expect(view).toHaveTextContent("格式尚未核对");
    expect(screen.queryByRole("textbox",{name:"文档草稿"})).toBeNull();
    expect(view).toHaveTextContent("依次选择「知识与记忆」和「AI 资产候选」。选择要查看的资产，核对固定版本。");
    fireEvent.click(within(view).getByRole("button",{name:"前往 AI 库"}));expect(route).toHaveBeenCalledWith("13");
    expect(bridge.call.mock.calls.some(([op])=>op==="document_draft")).toBe(false);expect(dirty).not.toHaveBeenCalledWith(true);
  });
  it.each(["valid","unknown"] as const)("opens rubric envelope (%s) read-only and links to its dedicated evaluation owner",async(kind)=>{
    const previous=bridge.call.getMockImplementation()!,route=vi.fn(),dirty=vi.fn();
    const rubric={...doc,document_id:"rubric_record",title:"普通命名",source_id:null,source_revision:null,editor_json:{type:"doc",content:[],attrs:{archeaxis_machine_rubric:{schema:kind==="valid"?"archeaxis.machine-rubric/v1":"archeaxis.machine-rubric/v999",request_id:"fixture",title:"准则",purpose:"证据保真",criteria:[{criterion_id:"fit",label:"真实性",expectation:"固定版本"}],sources:[]}}},text_projection:""};
    bridge.call.mockImplementation(async(op:string,payload:Record<string,unknown>)=>op==="documents_list"?{documents:[rubric]}:op==="document_get"&&payload.document_id===rubric.document_id?rubric:previous(op,payload));
    render(<CanonicalLibrarySpace purpose="reader" initialDocumentId={rubric.document_id} onLibraryView={route} onDirtyChange={dirty}/>);
    const view=await screen.findByRole("region",{name:"机器评测准则固定版本记录"});
    if(kind==="valid"){expect(view).toHaveTextContent("证据保真");expect(view).toHaveTextContent("固定版本");}
    else expect(view).toHaveTextContent("格式尚未核对");
    expect(screen.queryByRole("textbox",{name:"文档草稿"})).toBeNull();
    fireEvent.click(screen.getByRole("button",{name:"前往人工机器评测"}));expect(route).toHaveBeenCalledWith("14");
    expect(bridge.call.mock.calls.some(([op])=>op==="document_draft")).toBe(false);expect(dirty).not.toHaveBeenCalledWith(true);
  });
  it.each(["candidate","granted","unknown"] as const)("shows asset grant (%s) as a recorded status only and uses the dedicated owner",async(kind)=>{
    const previous=bridge.call.getMockImplementation()!,route=vi.fn(),dirty=vi.fn();
    const grant={...doc,document_id:"grant_record",title:"普通命名",source_id:null,source_revision:null,editor_json:{type:"doc",content:[],attrs:{archeaxis_asset_context_grant:{schema:kind==="unknown"?"archeaxis.asset-context-grant/v999":"archeaxis.asset-context-grant/v1",asset:{document_id:"asset_record",version:1,content_sha256:hash},purpose:"合成用途",consumer:"manual-context-packet",operations:["read_packet"],authorization_basis:"合成依据",expires_at:null,state:kind==="granted"?"granted":"candidate"}}},text_projection:""};
    bridge.call.mockImplementation(async(op:string,payload:Record<string,unknown>)=>op==="documents_list"?{documents:[grant]}:op==="document_get"&&payload.document_id===grant.document_id?grant:previous(op,payload));
    render(<CanonicalLibrarySpace purpose="reader" initialDocumentId={grant.document_id} onLibraryView={route} onDirtyChange={dirty}/>);
    const view=await screen.findByRole("region",{name:"AI 资产授权固定版本记录"});
    if(kind==="candidate"){expect(view).toHaveTextContent("候选（尚未生效）");expect(view).toHaveTextContent("合成用途");}
    else if(kind==="granted")expect(view).toHaveTextContent("已登记授权（当前是否可用仍需核对）");
    else expect(view).toHaveTextContent("格式尚未核对");
    expect(screen.queryByRole("textbox",{name:"文档草稿"})).toBeNull();
    expect(view).toHaveTextContent("依次选择「知识与记忆」和「AI 资产候选」。选择对应的固定资产，核对使用授权。");
    fireEvent.click(within(view).getByRole("button",{name:"前往 AI 库"}));expect(route).toHaveBeenCalledWith("13");
    expect(bridge.call.mock.calls.some(([op])=>op==="document_draft")).toBe(false);expect(dirty).not.toHaveBeenCalledWith(true);
  });
  it.each([["archeaxis_scene_position","06"],["archeaxis_imported_course_position","06"],["archeaxis_ai_asset","13"],["archeaxis_machine_rubric","14"],["archeaxis_asset_context_grant","13"]])("never offers generic P20 restore for reserved %s (unknown schema included)",async(namespace,owner)=>{
    const previous=bridge.call.getMockImplementation()!,route=vi.fn();
    const protectedDoc={...doc,document_id:"internal",title:"普通名称",version:2,editor_json:{type:"doc",content:[],attrs:{[namespace]:{schema:"unknown"}}}};
    bridge.call.mockImplementation(async(op:string,payload:Record<string,unknown>)=>op==="documents_list"?{documents:[protectedDoc]}:op==="document_get"?protectedDoc:op==="document_version"?{...protectedDoc,version:payload.version}:previous(op,payload));
    render(<CanonicalLibrarySpace purpose="history" initialDocumentId={protectedDoc.document_id} onLibraryView={route}/>);
    await screen.findByRole("heading",{name:"当前保存正文"});
    await userEvent.setup().click(screen.getByText("高级版本定位与恢复"));
    expect(screen.queryByRole("button",{name:"读取并恢复版本"})).toBeNull();
    await userEvent.setup().click(screen.getByRole("button",{name:"只读查看第 1 版"}));
    expect(await screen.findByRole("region",{name:"历史版本详情"})).toHaveTextContent("历史版本 1");
    fireEvent.click(screen.getAllByRole("button",{name:"前往专属记录管理"})[0]);expect(route).toHaveBeenCalledWith(owner);
    expect(bridge.call.mock.calls.some(([op])=>op==="document_restore")).toBe(false);
  });
  it.each(["historical-namespace","mismatched-id","mismatched-version","invalid-sha","changed-preview-sha"] as const)("refuses restore before write when the actual historical identity is %s",async(kind)=>{
    const previous=bridge.call.getMockImplementation()!;
    const current={...doc,document_id:"ordinary_current",title:"普通当前",version:2};
    let historyReads=0;
    bridge.call.mockImplementation(async(op:string,payload:Record<string,unknown>)=>{
      if(op==="documents_list")return {documents:[current]};
      if(op==="document_get")return current;
      if(op==="document_version"){
        historyReads++;
        return {...current,version:kind==="mismatched-version"?2:1,document_id:kind==="mismatched-id"?"wrong":current.document_id,
          content_sha256:kind==="invalid-sha"?"invalid":kind==="changed-preview-sha"&&historyReads>1?"b".repeat(64):hash,
          editor_json:kind==="historical-namespace"?{type:"doc",content:[],attrs:{archeaxis_ai_asset:{schema:"unknown"}}}:current.editor_json};
      }
      return previous(op,payload);
    });
    render(<CanonicalLibrarySpace purpose="history" initialDocumentId={current.document_id}/>);
    await screen.findByRole("heading",{name:"当前保存正文"});
    await userEvent.setup().click(screen.getByText("高级版本定位与恢复"));
    if(kind==="changed-preview-sha"){fireEvent.click(screen.getByRole("button",{name:"只读查看历史版本"}));await screen.findByRole("region",{name:"历史版本详情"});}
    fireEvent.click(screen.getByRole("button",{name:"读取并恢复版本"}));
    await screen.findByRole("alert");
    expect(bridge.call.mock.calls.some(([op])=>op==="document_restore")).toBe(false);
  });
  it.each(["wrong-id","bad-version","bad-hash"] as const)("retains selected content when document_get returns %s",async(kind)=>{
    const previous=bridge.call.getMockImplementation()!;
    const other={...doc,document_id:"other",title:"第二份"};
    bridge.call.mockImplementation(async(op,p)=>{
      if(op==="documents_list")return {documents:[doc,other]};
      if(op==="document_get"&&p.document_id===other.document_id)return {...other,document_id:kind==="wrong-id"?"not-requested":other.document_id,version:kind==="bad-version"?0:other.version,content_sha256:kind==="bad-hash"?"broken":other.content_sha256};
      return previous(op,p);
    });
    render(<ArchivedLibrarySpace/>);
    const user=userEvent.setup();
    await user.click(await screen.findByRole("button",{name:"样板.txt · 文档"}));
    await screen.findByRole("textbox",{name:"文档草稿"});
    await user.click(screen.getByRole("button",{name:"第二份 · 文档"}));
    expect(await screen.findByRole("alert")).toHaveTextContent("当前内容仍保留");
    expect(screen.getByRole("textbox",{name:"文档草稿"})).toHaveTextContent("已保存笔记");
    expect(screen.queryByText("文档已打开。")).toBeNull();
  });
  it.each([
    ["same","current"],["version","pinned"],["hash","pinned"],["version","current"],["hash","current"],
  ] as const)("rechecks the exact resource document pin before opening the current reader (%s; catalog %s)",async (mode,catalog)=>{
    const previous=bridge.call.getMockImplementation()!;
    const pinned={...doc,document_id:"resource_exact_note",title:"资源固定笔记",source_id:null,source_revision:null};
    const newerText="新版独有正文，不得读入";
    const actual=mode==="same"?pinned:{...pinned,title:"禁止静默打开的新版",version:mode==="version"?pinned.version+1:pinned.version,content_sha256:mode==="hash"?"b".repeat(64):pinned.content_sha256,
      editor_json:{...pinned.editor_json,content:[{...pinned.editor_json.content[0],content:[{type:"text",text:newerText}]}]},text_projection:newerText};
    const listed=catalog==="pinned"?pinned:actual;
    const summary={document_id:listed.document_id,title:listed.title,version:listed.version,content_sha256:listed.content_sha256,source_id:listed.source_id,source_revision:listed.source_revision};
    bridge.call.mockImplementation(async(op,p)=>op==="documents_list"?{documents:[summary]}:op==="document_get"&&p.document_id===pinned.document_id?actual:previous(op,p));
    render(<CanonicalLibrarySpace purpose="reader" initialDocumentId={pinned.document_id}
      expectedInitialDocument={{document_id:pinned.document_id,version:pinned.version,content_sha256:pinned.content_sha256}}/>);
    if(mode==="same"){
      expect(await screen.findByRole("textbox",{name:"文档草稿"})).toHaveTextContent("已保存笔记");
    }else{
      expect(await screen.findByText(/所选文档固定版本已变化；未打开新版/)).toBeVisible();
      expect(screen.queryByRole("textbox",{name:"文档草稿"})).not.toBeInTheDocument();
      expect(screen.queryByText(newerText)).not.toBeInTheDocument();
      expect(screen.queryByRole("heading",{name:"内容详情"})).not.toBeInTheDocument();
      if(catalog==="pinned"){
        expect(screen.queryByText(actual.title)).not.toBeInTheDocument();
        expect(screen.getByRole("button",{name:"打开文档 "+pinned.title})).toBeInTheDocument();
      }else{
        // A current directory summary is not a successful fixed document read.
        // Its title/version may be visible only inside this actual directory card.
        const card=screen.getByRole("button",{name:"打开文档 "+actual.title}).closest('[data-context-surface="document-card"]');
        expect(card).not.toBeNull();
        expect(card).toHaveTextContent(actual.title);
        expect(card).toHaveTextContent("v"+actual.version);
        expect(screen.getAllByText(actual.title).every(el=>card!.contains(el))).toBe(true);
      }
    }
    expect(bridge.call).toHaveBeenCalledWith("document_get",{document_id:pinned.document_id});
  });
  it("does not switch a fixed document to a same-ID different original revision",async()=>{
    const previous=bridge.call.getMockImplementation()!;
    const different={...source,sha256:"b".repeat(64),source_revision:"b".repeat(64)};
    bridge.call.mockImplementation(async(op,p)=>op==="sources_list"?{sources:[different]}:previous(op,p));
    render(<ArchivedLibrarySpace/>);
    await userEvent.setup().click(await screen.findByRole("button",{name:"样板.txt · 文档"}));
    expect(await screen.findByText(/关联的固定原件尚未核对/)).toBeVisible();
    expect(screen.getByRole("textbox",{name:"文档草稿"})).toBeVisible();
    expect(bridge.call.mock.calls.some(([op])=>op==="source_original")).toBe(false);
  });
  it.each(["id","version","hash","source","projection","body","network"] as const)("retains current version and never repeats an unverified restore ACK: %s",async(kind)=>{
    const prior=bridge.call.getMockImplementation()!;
    const current={...doc,document_id:"ack_test",title:"恢复核验样本",version:2,text_projection:"当前正文"};
    const historical={...current,version:1,content_sha256:"a".repeat(64),text_projection:"历史正文"};
    bridge.call.mockImplementation(async(op,p)=>{
      if(op==="documents_list")return {documents:[current]};
      if(op==="document_get")return current;
      if(op==="document_version")return historical;
      if(op==="document_restore"){
        if(kind==="network")throw new Error("transport");
        return {...historical,version:kind==="version"?2:3,document_id:kind==="id"?"other":current.document_id,content_sha256:kind==="hash"?"b".repeat(64):historical.content_sha256,source_revision:kind==="source"?"c".repeat(64):historical.source_revision,text_projection:kind==="projection"?"wrong":historical.text_projection,editor_json:kind==="body"?{type:"doc",content:[]}:historical.editor_json};
      }
      return prior(op,p);
    });
    render(<CanonicalLibrarySpace purpose="history" initialDocumentId={current.document_id}/>);
    await screen.findByRole("heading",{name:"当前保存正文"});
    await userEvent.setup().click(screen.getByText("高级版本定位与恢复"));
    fireEvent.click(screen.getByRole("button",{name:"读取并恢复版本"}));
    expect(await screen.findByText(/恢复结果尚未核对/)).toBeVisible();
    expect(screen.getByRole("article",{name:"文档正文与编辑"})).toHaveTextContent("当前正文");
    expect(screen.queryByText(/已从版本.*恢复为新版本/)).toBeNull();
    expect(bridge.call.mock.calls.filter(([op])=>op==="document_restore")).toHaveLength(1);
  });
  it.each(["before-write","after-write"] as const)("never applies old-workspace restore requests or ACKs after invalidation: %s",async(phase)=>{
    const previous=bridge.call.getMockImplementation()!;
    const current={...doc,document_id:"restore_scope",title:"工作区恢复样本",source_id:null,source_revision:null,version:2,text_projection:"当前正文"};
    const historical={...current,version:1,content_sha256:"a".repeat(64),text_projection:"历史正文"};
    let complete!:(value:unknown)=>void;
    bridge.call.mockImplementation(async(op,p)=>{
      if(op==="documents_list")return {documents:[current]};
      if(op==="document_get")return current;
      if(op==="document_version")return phase==="before-write"?new Promise(resolve=>{complete=resolve;}):historical;
      if(op==="document_restore")return new Promise(resolve=>{complete=resolve;});
      return previous(op,p);
    });
    let server:WorkingRead={schema:"archeaxis.ui-working-state/v1",workspace_id:"a".repeat(32),restore_epoch:"initial",state_revision:1,
      state:{drafts:{},opened_documents:[],active_document:null,page_id:null,pending_original:null},draft_digests:{},
      pending_document_id:null,recovery_candidates:null,recovery_requires_confirmation:false};
    const session=new CoreWorkingStateSession({read:async()=>structuredClone(server),write:vi.fn(),clearSaved:vi.fn(),recover:vi.fn()});
    await session.load();
    vi.stubGlobal("__TAURI__",{core:{invoke:vi.fn()}});
    try{
      render(<CoreWorkingStateProvider session={session}><CanonicalLibrarySpace purpose="history" initialDocumentId={current.document_id}/></CoreWorkingStateProvider>);
      await screen.findByRole("heading",{name:"当前保存正文"});
      await userEvent.setup().click(screen.getByText("高级版本定位与恢复"));
      fireEvent.click(screen.getByRole("button",{name:"读取并恢复版本"}));
      await waitFor(()=>expect(complete).toBeTypeOf("function"));
      server={...server,workspace_id:"b".repeat(32),restore_epoch:"c".repeat(32),state_revision:2};
      await act(async()=>{await session.load();});
      await act(async()=>{complete(phase==="before-write"?historical:{...historical,version:3});});
      expect(screen.getByRole("article",{name:"文档正文与编辑"})).toHaveTextContent("当前正文");
      expect(screen.queryByText(/已从版本.*恢复为新版本/)).toBeNull();
      expect(bridge.call.mock.calls.filter(([op])=>op==="document_restore")).toHaveLength(phase==="before-write"?0:1);
    }finally{vi.stubGlobal("__TAURI__",undefined);}
  });
  it("P20 navigation focuses real content areas without fake toggle states or writes",async()=>{
    const current={...doc,document_id:"history_target",source_id:null,source_revision:null,version:2};
    const prior=bridge.call.getMockImplementation()!;
    bridge.call.mockImplementation(async(op,p)=>op==="documents_list"?{documents:[current]}:op==="document_get"?current:prior(op,p));
    render(<CanonicalLibrarySpace purpose="history" initialDocumentId={current.document_id}/>);
    await screen.findByRole("heading",{name:"当前保存正文"});
    const user=userEvent.setup(),toolbar=within(screen.getByRole("group",{name:"阅读辅助视图"}));
    const history=screen.getByRole("region",{name:"文档版本视图"});
    const body=within(history).getByRole("region",{name:"正文与原件滚动区"});
    const detail=within(history).getByRole("complementary",{name:"内容详情"});
    const detailBody=within(detail).getByRole("region",{name:"内容详情滚动区域"});
    expect(body).toHaveAttribute("data-business-scroll-owner","history-body");
    expect(detailBody).toHaveAttribute("data-business-scroll-owner","history-inspector");
    expect(within(detail).getByRole("heading",{name:"内容详情"}).parentElement).toBe(detail);
    expect(within(detailBody).queryByRole("heading",{name:"内容详情"})).toBeNull();
    const title=within(history).getByRole("heading",{name:current.title,level:2});
    const heading=title.closest("header")!;
    expect(title.parentElement).toBe(heading);
    expect(within(heading).queryByText("历史与版本")).toBeNull();
    expect(within(heading).getByText("独立文档").closest(".tide-reader-meta")).toHaveTextContent("独立文档 · V2");
    await user.click(toolbar.getByRole("button",{name:"版本"}));expect(screen.getByLabelText("文档版本导航")).toHaveFocus();
    expect(detailBody).toContainElement(screen.getByLabelText("文档版本导航"));
    const versionControls=within(detailBody).getByRole("region",{name:"版本与影响"});
    expect(versionControls).toHaveTextContent("版本对照");
    expect(versionControls.compareDocumentPosition(within(detailBody).getByText("系统与诊断"))
      & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    detailBody.scrollTop=35;
    await user.click(toolbar.getByRole("button",{name:"属性与引用"}));expect(screen.getByRole("heading",{name:"内容详情"})).toHaveFocus();
    expect(detailBody.scrollTop).toBe(0);
    await user.click(toolbar.getByRole("button",{name:"正文"}));expect(screen.getByRole("article",{name:"文档正文与编辑"})).toHaveFocus();
    expect(toolbar.getByRole("button",{name:"版本"})).not.toHaveAttribute("aria-pressed");
    expect(bridge.call.mock.calls.some(([op])=>op==="document_restore"||op==="document_draft")).toBe(false);
  });
  it("P02 distinguishes same-name same-hash originals and same-title notes without changing their real keys",async()=>{
    const prior=bridge.call.getMockImplementation()!,read=vi.fn(()=>true);
    const other={...source,source_id:"second_same_hash"};
    const secondDoc={...doc,document_id:"second_doc"};
    bridge.call.mockImplementation(async(op,p)=>op==="sources_list"?{sources:[source,other]}:op==="documents_list"?{documents:[doc,secondDoc]}:prior(op,p));
    render(<MaterialVisit><CanonicalLibrarySpace purpose="library" onReadSource={read}/></MaterialVisit>);
    const buttons=await screen.findAllByRole("button",{name:/^打开原件 样板.txt.*同名/});
    expect(buttons).toHaveLength(2);
    expect(buttons[0].getAttribute("aria-label")).not.toBe(buttons[1].getAttribute("aria-label"));
    await userEvent.setup().click(buttons[1]);
    expect(read).toHaveBeenLastCalledWith({source_id:other.source_id,source_revision:hash,sha256:hash});
    expect(screen.getAllByRole("button",{name:/^打开文档 样板.txt · 同名/})).toHaveLength(2);
  });
  it("keeps a normal note editable even if the title looks like an AI asset",async()=>{
    const previous=bridge.call.getMockImplementation()!;
    const note={...doc,document_id:"normal_note",title:"AI 资产普通学习笔记",source_id:null,source_revision:null};
    bridge.call.mockImplementation(async(op:string,payload:Record<string,unknown>)=>op==="documents_list"?{documents:[note]}:op==="document_get"&&payload.document_id===note.document_id?note:previous(op,payload));
    render(<CanonicalLibrarySpace purpose="reader" initialDocumentId={note.document_id}/>);
    expect(await screen.findByRole("textbox",{name:"文档草稿"})).toBeVisible();
    expect(screen.queryByRole("region",{name:"AI 资产固定版本记录"})).toBeNull();
  });
  it("SIMULATED: an empty reader opens the actual import action without changing the URL directly", async () => {
    const previous=bridge.call.getMockImplementation()!,onImport=vi.fn();
    bridge.call.mockImplementation(async(op:string,payload:Record<string,unknown>)=>op==="documents_list"?{documents:[]}:op==="sources_list"?{sources:[]}:previous(op,payload));
    const hashBefore=window.location.hash;
    render(<CanonicalLibrarySpace purpose="reader" onOpenImport={onImport}/>);
    const button=await screen.findByRole("button",{name:"导入第一份资料"}); fireEvent.click(button);
    expect(onImport).toHaveBeenCalledOnce(); expect(window.location.hash).toBe(hashBefore);
    expect(bridge.call.mock.calls.some(([op])=>op==="document_create")).toBe(false);
  });

  it("SIMULATED: a failed initial reader list offers retry and never reports an empty library", async () => {
    bridge.call.mockRejectedValue(new Error("not connected"));
    render(<CanonicalLibrarySpace purpose="reader" onOpenImport={vi.fn()}/>);
    expect(await screen.findByRole("heading",{name:"资料列表暂时无法读取"})).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("资料列表读取失败，请刷新。");
    expect(screen.getByRole("button",{name:/查看诊断.*资料列表读取错误/})).toBeEnabled();
    expect(screen.queryByRole("button",{name:"导入第一份资料"})).not.toBeInTheDocument();
    expect(screen.queryByRole("button",{name:"新建原创笔记"})).not.toBeInTheDocument();
    const calls=bridge.call.mock.calls.length; fireEvent.click(screen.getByRole("button",{name:"刷新资料列表"}));
    await waitFor(()=>expect(bridge.call.mock.calls.length).toBeGreaterThan(calls));
  });
  it.each(["CURRENT","STALE","UNSUPPORTED","MISSING"])("SIMULATED: %s locator must be independently revalidated before navigation", async(status)=>{
    const position=JSON.stringify({type:"text",start:0,end:12,checksum:hash});
    const previous=bridge.call.getMockImplementation()!;
    bridge.call.mockImplementation(async(op:string,payload:Record<string,unknown>)=>op==="anchors_list"
      ? {anchors:[{anchor_id:"anchor_recheck",source_id:source.source_id,source_revision:hash,position,location_status:"located"}]}
      : op==="anchor_resolve" ? assertCoreDto("AnchorResolutionDto",{source_id:source.source_id,anchor_id:"anchor_recheck",status,reason:"fixture",source_revision:hash,current_source_revision:hash,position,scope:"locator_provenance_only"})
      : previous(op,payload));
    render(<ArchivedLibrarySpace/>);
    const user=userEvent.setup();
    await user.click(await screen.findByRole("button",{name:"样板.txt"}));
    await user.click(await screen.findByRole("button",{name:/正文 · 字节/}));
    await waitFor(()=>expect(bridge.call).toHaveBeenCalledWith("anchor_resolve",{source_id:source.source_id,anchor_id:"anchor_recheck"}));
    if(status==="CURRENT") await waitFor(()=>expect(screen.getByLabelText("原件正文")).toHaveFocus());
    else {await screen.findByText(/引用定位未通过当前核验/);expect(screen.getByLabelText("原件正文")).not.toHaveFocus();}
    expect(bridge.call.mock.calls.some(([op])=>op==="anchor_create"||op==="document_draft")).toBe(false);
  });
  beforeEach(() => {
    vi.stubGlobal("crypto", webcrypto);
    bridge.call.mockReset();
    createdNotes.clear();
    doc = { ...doc, version: 1 };
    bridge.call.mockImplementation(async (operation: string, payload: Record<string, unknown>) => {
      switch (operation) {
        case "sources_list": return { sources: [source] };
        case "documents_list": return { documents: [doc] };
        case "source_original": return { source_id: source.source_id, name: source.original_name, media_type: "text/plain", sha256: hash, content_base64: Buffer.from("原文样板").toString("base64") };
        case "anchors_list": return { anchors: [] };
        case "document_get": return doc;
        case "document_version": return createdNotes.get(payload.document_id as string)??{ ...doc, version: payload.version };
        case "document_restore": return { ...doc, version: ((payload.body as {expected_version:number}).expected_version)+1 };
        case "anchor_create": return { anchor_id: "anchor_test", source_id: source.source_id, source_revision: hash, position: (payload.body as Record<string, unknown>).position, location_status: "bound_revision" };
        case "document_draft": return { ...doc, editor_json: (payload.body as Record<string, unknown>).editor_json, version: doc.version + 1 };
        case "document_export": return {document_id:doc.document_id,version:doc.version,format:payload.format,source_revision:hash,projection_sha256:hash,files:[{path:"document.md",media_type:"text/markdown",content:"已保存笔记"}]};
        case "document_export_save": return {directory:"exports/doc_test/markdown/version-1",version:doc.version,files:["document.md","manifest.json"]};
        default: throw new Error(operation);
      }
    });
  });
  it.each(["source","document"])("SIMULATED: %s opens the linked pair beyond 500 namesakes without dropping the saved note",async route=>{
    const previous=bridge.call.getMockImplementation()!, otherHash=createHash("sha256").update("异字节").digest("hex");
    const recent=Array.from({length:500},(_,i)=>({...source,source_id:"recent_"+i,source_revision:otherHash,sha256:otherHash}));
    bridge.call.mockImplementation(async(op:string,payload:Record<string,unknown>)=>{
      if(op==="sources_list")return {sources:recent};
      if(op==="source_get")return source;
      return previous(op,payload);
    });
    render(<CanonicalLibrarySpace purpose="reader" initialDocumentId={route==="document"?doc.document_id:undefined}
      initialSourceTarget={route==="source"?source:undefined}/>);
    expect(await screen.findByRole("textbox",{name:"文档草稿"})).toHaveTextContent("已保存笔记");
    expect(screen.getByRole("region",{name:"阅读与编辑文档视图"})).not.toHaveAttribute("data-reader-original-density");
    const original=screen.getByRole("button",{name:"原件"});
    if(original.getAttribute("aria-pressed")!=="true")fireEvent.click(original);
    expect(await screen.findByLabelText("并排原件正文")).toHaveTextContent("原文样板");
    expect(bridge.call.mock.calls.filter(([op])=>op==="source_get")).toEqual([["source_get",{source_id:source.source_id}]]);
    expect(bridge.call).toHaveBeenCalledWith("document_get",{document_id:doc.document_id});
    expect(bridge.call.mock.calls.filter(([op])=>op==="source_original")).toEqual([["source_original",{source_id:source.source_id}]]);
  });
  it("SIMULATED: an unavailable linked revision keeps the selected document editable",async()=>{
    const previous=bridge.call.getMockImplementation()!, changed="b".repeat(64);
    bridge.call.mockImplementation(async(op:string,payload:Record<string,unknown>)=>{
      if(op==="sources_list")return {sources:[]};
      if(op==="source_get")return {...source,source_revision:changed,sha256:changed};
      return previous(op,payload);
    });
    render(<CanonicalLibrarySpace purpose="reader" initialDocumentId={doc.document_id}/>);
    await screen.findByText(/关联原件未完成核验/);
    expect(await screen.findByRole("textbox",{name:"文档草稿"})).toHaveTextContent("已保存笔记");
    expect(bridge.call).toHaveBeenCalledWith("source_get",{source_id:source.source_id});
    expect(bridge.call.mock.calls.some(([op])=>op==="source_original"||op==="anchors_list")).toBe(false);
    expect(screen.queryByLabelText("并排原件正文")).toBeNull();
  });
  it("leaves DeepTutor scratch with its owning journal instead of retaining a reader draft after acknowledgement",async()=>{
    const journeyId=`doc_req_${"b".repeat(64)}`;
    const scratch:WorkingState["drafts"]={ [journeyId]:{base_version:7,editor_json:{type:"doc",content:[],attrs:{[JOURNEY_NAMESPACE]:{schema:JOURNEY_SCHEMA}}}} };
    let server:WorkingRead={schema:"archeaxis.ui-working-state/v1",workspace_id:"a".repeat(32),restore_epoch:"initial",state_revision:1,
      state:{drafts:scratch,opened_documents:[],active_document:null,page_id:null,pending_original:null},draft_digests:{[journeyId]:hash},
      pending_document_id:null,recovery_candidates:null,recovery_requires_confirmation:false};
    const session=new CoreWorkingStateSession({read:async()=>structuredClone(server),write:vi.fn(),clearSaved:vi.fn(),recover:vi.fn()});
    const dirty=vi.fn();
    await session.load();
    vi.stubGlobal("__TAURI__",{core:{invoke:vi.fn()}});
    const reader=render(<CoreWorkingStateProvider session={session}><CanonicalLibrarySpace purpose="reader" onDirtyChange={dirty}/></CoreWorkingStateProvider>);
    try {
      expect(dirty).toHaveBeenLastCalledWith(false);
      expect(session.getSnapshot().state.drafts[journeyId]).toEqual(scratch[journeyId]);
      async function loadDrafts(drafts:WorkingState["drafts"]){
        server={...server,state_revision:server.state_revision+1,state:{...server.state,drafts},
          draft_digests:Object.fromEntries(Object.keys(drafts).map(id=>[id,hash]))};
        await act(async()=>{await session.load();});
      }
      await loadDrafts({});
      expect(dirty).toHaveBeenLastCalledWith(false);
      await loadDrafts(scratch);
      expect(dirty).toHaveBeenLastCalledWith(false);
      await loadDrafts({});
      expect(dirty).toHaveBeenLastCalledWith(false);
      act(()=>session.rememberDraft(doc.document_id,{...doc.editor_json,type:"doc"},doc.version));
      expect(dirty).toHaveBeenLastCalledWith(true);
    } finally {
      reader.unmount();
      vi.unstubAllGlobals();
    }
  });
  it("SIMULATED: an opened reader exposes separate keyboard focus regions without changing the saved document",async()=>{
    render(<CanonicalLibrarySpace purpose="reader" initialDocumentId={doc.document_id}/>);
    const editor=await screen.findByRole("textbox",{name:"文档草稿"});
    expect(editor).toHaveTextContent("已保存笔记");
    const reader=screen.getByRole("region",{name:"阅读与编辑文档视图"});
    expect(reader).toHaveAttribute("data-reader-layout","split");
    fireEvent.click(screen.getByRole("button",{name:"属性与引用"}));
    const body=screen.getByRole("region",{name:"正文与原件滚动区"}),details=screen.getByRole("complementary",{name:"内容详情"});
    expect(body).toHaveAttribute("tabindex","0");expect(details).toHaveAttribute("tabindex","0");
    body.focus();expect(body).toHaveFocus();details.focus();expect(details).toHaveFocus();
    expect(within(body).getByRole("textbox",{name:"文档草稿"})).toBe(editor);
    expect(bridge.call.mock.calls.some(([op])=>["document_draft","document_create","model_configuration_put"].includes(op))).toBe(false);
  });
  it("SIMULATED: reader backlinks belong to the selected historical version and open a pinned source", async () => {
    const previous = bridge.call.getMockImplementation()!, open = vi.fn();
    const current = { ...doc, version: 3, text_projection: doc.text_projection+"追加的判断" }, old = { ...doc, version: 1, content_sha256: "a".repeat(64) };
    const source = { kind: "document", document_id: "source_note", version: 4, block_id: null };
    bridge.call.mockImplementation(async (op, payload) => {
      if (op === "documents_list") return { documents: [current] };
      if (op === "document_get") return current;
      if (op === "document_version" && payload.version === 1) return old;
      if (op === "document_graph") return {
        schema: "archeaxis.relation-projection/v1", center: old, unsupported_sources: [],
        scan: { scanned: 2, next_cursor: null, complete: true },
        nodes: [{ key: "source_note@4", status: "resolved", reference: source }],
        edges: [{ id: "incoming", direction: "backlink", from: "source_note@4",
          relation: { kind: "related", label: "最初的轨道记录", target: { kind: "document", document_id: old.document_id, version: 1 } },
          source_snapshot: { document_id: source.document_id, version: source.version, content_sha256: "b".repeat(64) } }],
      };
      return previous(op, payload);
    });
    const user = userEvent.setup();
    render(<CanonicalLibrarySpace purpose="reader" initialDocumentId={doc.document_id} onOpenReference={open}/>);
    const editor = await screen.findByRole("textbox", { name: "文档草稿" });
    await user.click(screen.getByRole("button", { name: "版本" }));
    await user.click(screen.getByRole("button", { name: "只读查看第 1 版" }));
    const history = within(await screen.findByRole("region", { name: "历史版本详情" }));
    expect(history.getByRole("region",{name:"两版正文变化"})).toHaveTextContent(/新增正文.*追加的判断/);
    expect(bridge.call.mock.calls.some(([op]) => op === "document_graph")).toBe(false);
    await user.click(history.getByRole("button", { name: "读取第 1 版反向链接" }));
    expect(bridge.call).toHaveBeenCalledWith("document_graph", { document_id: doc.document_id, version: 1 });
    await user.click(await history.findByRole("button", { name: "打开来源固定版本 1 · 名称待核对 · 第 4 版" }));
    expect(open).toHaveBeenCalledWith(source);
    await user.click(screen.getByRole("button", { name: "只读查看第 2 版" }));
    expect(await screen.findByRole("button", { name: "读取第 2 版反向链接" })).toBeVisible();
    expect(screen.queryByText("来源 1 · 名称待核对 · 第 4 版")).toBeNull();
    expect(screen.getByRole("textbox", { name: "文档草稿" })).toBe(editor);
    expect(bridge.call.mock.calls.some(([op]) => ["document_draft", "document_restore", "document_create"].includes(op))).toBe(false);
  });
  it("SIMULATED: the reader compares exact saved versions without writing and Escape returns focus", async () => {
    const previous = bridge.call.getMockImplementation()!;
    const saved = {...doc, version: 8, text_projection: "当前保存内容八"};
    const older = {...doc, version: 1, text_projection: "较早保存内容一"};
    bridge.call.mockImplementation(async (op: string, args: Record<string, unknown>) => {
      if (op === "documents_list") return { documents: [saved] };
      if (op === "document_get") return saved;
      if (op === "document_version") return older;
      return previous(op, args);
    });
    const user = userEvent.setup();
    render(<CanonicalLibrarySpace purpose="reader" initialDocumentId={saved.document_id}/>);
    const editor = await screen.findByRole("textbox", {name:"文档草稿"});
    const trigger = screen.getByRole("button",{name:"版本"});
    await user.click(trigger);
    expect(screen.queryByRole("spinbutton",{name:"恢复历史版本"})).not.toBeInTheDocument();
    expect(screen.queryByRole("button",{name:"只读查看第 1 版"})).not.toBeInTheDocument();
    await user.click(screen.getByRole("button",{name:"较早版本"}));
    await user.click(screen.getByRole("button",{name:"只读查看第 1 版"}));
    const compare = await screen.findByRole("group",{name:"已保存版本比较"});
    expect(compare).toHaveTextContent("较早保存内容一");
    expect(compare).toHaveTextContent("当前保存内容八");
    expect(screen.getByRole("textbox",{name:"文档草稿"})).toBe(editor);
    expect(bridge.call).toHaveBeenCalledWith("document_version",{document_id:saved.document_id,version:1});
    expect(bridge.call.mock.calls.some(([op])=>["document_draft","document_restore","document_create"].includes(op))).toBe(false);
    await user.keyboard("{Escape}");
    expect(trigger).toHaveFocus();
    expect(screen.queryByRole("group",{name:"已保存版本比较"})).not.toBeInTheDocument();
  });
  it("SIMULATED: page20 keeps the history reader independent of runtime checks while reading an immutable version",async()=>{
    render(<SpaceView spaceId="settings" uiPageId="20" initialDocumentId={doc.document_id} onInspect={vi.fn()} onNavigate={vi.fn()}/>);
    const current=await screen.findByRole("heading",{name:"当前保存正文"});
    const wrapper=screen.getByRole("region",{name:"历史与来源"}),reader=screen.getByRole("region",{name:"文档版本视图"});
    expect(reader.parentElement).toBe(wrapper);
    expect(wrapper.matches('.stitch-history-page:has(> .stitch-reader-page[data-reader-layout="split"])')).toBe(true);
    const body=screen.getByRole("region",{name:"正文与原件滚动区"}),details=screen.getByRole("complementary",{name:"内容详情"});
    expect(body).toContainElement(current);expect(body).toHaveTextContent(doc.text_projection);
    expect(screen.queryByRole("textbox",{name:"文档草稿"})).not.toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("button",{name:"只读查看历史版本"}));
    const old=await screen.findByRole("region",{name:"历史版本详情"});
    expect(old).toHaveTextContent("历史版本 1");
    const historyScroll=within(details).getByRole("region",{name:"内容详情滚动区域"});
    expect(historyScroll).toContainElement(old);
    expect(historyScroll).toContainElement(within(old).getByRole("button",{name:"关闭历史详情"}));
    expect(body).toHaveAttribute("data-business-scroll-owner","history-body");
    expect(bridge.call).toHaveBeenCalledWith("document_version",{document_id:doc.document_id,version:1});
    body.focus();expect(body).toHaveFocus();details.focus();expect(details).toHaveFocus();
    expect(within(wrapper).queryByText("当前运行身份与来源")).toBeNull();
    expect(bridge.call.mock.calls.some(([op])=>op==="system_version")).toBe(false);
    expect(bridge.call.mock.calls.some(([op])=>["document_draft","document_restore","document_create","model_configuration_put","material_question"].includes(op))).toBe(false);
  });
  it("SIMULATED: a source hash stays in diagnostics instead of the inspector version", async () => {
    const previous = bridge.call.getMockImplementation()!;
    bridge.call.mockImplementation((operation:string, payload:Record<string,unknown>) => operation === "documents_list"
      ? Promise.resolve({documents:[]}) : previous(operation,payload));
    const onInspect = vi.fn();
    render(<ArchivedLibrarySpace onInspect={onInspect} />);
    await userEvent.setup().click(await screen.findByRole("button", {name:source.original_name}));
    await waitFor(() => expect(onInspect).toHaveBeenCalled());
    const target = onInspect.mock.calls.at(-1)![0];
    expect(target.version).toBeUndefined();
    expect(target.identityDetails).toEqual({source_id:source.source_id,source_revision:hash,raw_sha256:hash,anchor_count:0});
    expect(target.title).toBe(source.original_name);
    expect(target.lifecycle).toBe("原件已保存");
  });
  it("SIMULATED: a source draft retries the identical frozen request after a lost ACK", async () => {
    const previous=bridge.call.getMockImplementation()!;
    let saved: typeof doc | null=null;
    let first=true;
    bridge.call.mockImplementation(async(operation:string,payload:Record<string,unknown>)=>{
      if(operation==="documents_list")return {documents:[]};
      if(operation==="document_create") {
        const body=payload.body as {create_request_id:string;source_id:string;source_revision:string;title:string;editor_json:typeof doc.editor_json};
        expect(body.create_request_id).toMatch(/^note_/);
        const node=body.editor_json.content[0];
        saved={...doc,document_id:"doc_req_"+createHash("sha256").update(body.create_request_id).digest("hex"),
          source_id:body.source_id,source_revision:body.source_revision,title:body.title,editor_json:structuredClone(body.editor_json),text_projection:"原文样板",
          blocks:[{block_id:node.attrs.block_id,kind:"paragraph",ordinal:0,node_json:node,text_projection:"原文样板",codec_status:"known"}] as typeof doc.blocks};
        if(first){first=false;throw new Error("lost ACK");}return saved;
      }
      if(operation==="document_version"&&saved&&payload.document_id===saved.document_id)return saved;
      if(operation==="document_get"&&saved&&payload.document_id===saved.document_id)return saved;
      return previous(operation,payload);
    });
    render(<ArchivedLibrarySpace/>);
    const user=userEvent.setup();
    await user.click(await screen.findByRole("button",{name:"样板.txt"}));
    await user.click(await screen.findByRole("button",{name:"创建可编辑草稿"}));
    await screen.findByLabelText("待确认的笔记创建");
    await user.click(screen.getByRole("button",{name:"刷新资料列表"}));
    await waitFor(()=>expect(screen.getByRole("button",{name:"刷新资料列表"})).toBeEnabled());
    expect(screen.getByLabelText("待确认的笔记创建")).toBeInTheDocument();
    await user.click(screen.getByRole("button",{name:"重试同一次笔记创建"}));
    await waitFor(()=>expect(screen.getByRole("textbox",{name:"文档草稿"})).toHaveTextContent("原文样板"));
    const sent=bridge.call.mock.calls.filter(([operation])=>operation==="document_create").map(([,payload])=>payload);
    expect(sent).toHaveLength(2);expect(sent[1]).toEqual(sent[0]);
  });
  it("SIMULATED: same-space object navigation preserves dirty text and focuses actual version controls without writes", async () => {
    const onDirtyChange = vi.fn();
    const {rerender} = render(<ArchivedLibrarySpace onDirtyChange={onDirtyChange} />);
    await userEvent.setup().click(await screen.findByRole("button", {name:"样板.txt · 文档"}));
    const textbox = await screen.findByRole("textbox", {name:"文档草稿"});
    fireEvent.compositionStart(textbox);
    act(() => {(textbox as HTMLElement & {editor:Editor}).editor.commands.setContent({type:"doc",content:[{type:"paragraph",content:[{type:"text",text:"导航仍保留未保存正文"}]}]},{emitUpdate:true});});
    await screen.findByText(/尚未保存 · 当前已保存版本/);
    bridge.call.mockClear(); onDirtyChange.mockClear();
    rerender(<ArchivedLibrarySpace onDirtyChange={onDirtyChange} navigation={{section:"versions",sequence:1}} />);
    expect(screen.getByLabelText("文档版本导航")).toHaveFocus();
    expect(screen.getByRole("textbox", {name:"文档草稿"})).toBe(textbox);
    expect(textbox).toHaveTextContent("导航仍保留未保存正文");
    expect(onDirtyChange).not.toHaveBeenCalled(); expect(bridge.call).not.toHaveBeenCalled();
  });
  it("SIMULATED: refreshed metadata does not replace the selected original or remount a dirty editor",async()=>{
    render(<ArchivedLibrarySpace/>);const user=userEvent.setup();await user.click(await screen.findByRole("button",{name:"样板.txt"}));
    const original=await screen.findByLabelText("原件正文");const textbox=await screen.findByRole("textbox",{name:"文档草稿"});
    fireEvent.compositionStart(textbox);act(()=>{(textbox as HTMLElement&{editor:Editor}).editor.commands.setContent({type:"doc",content:[{type:"paragraph",content:[{type:"text",text:"未保存，刷新必须保留"}]}]},{emitUpdate:true});});
    const served=bridge.call.getMockImplementation()!;bridge.call.mockImplementation(async(op,payload)=>op==="documents_list"?{documents:[{...doc,title:"新列表标题",version:2}],next_cursor:null,snapshot_count:1}:served(op,payload));
    bridge.call.mockClear();act(()=>window.dispatchEvent(new Event("archeaxis-job-changed")));
    await screen.findByRole("button",{name:"新列表标题 · 文档"});
    expect(screen.getByRole("textbox",{name:"文档草稿"})).toBe(textbox);expect(textbox).toHaveTextContent("未保存，刷新必须保留");expect(screen.getByLabelText("原件正文")).toBe(original);
    expect(bridge.call.mock.calls.map(([op])=>op).sort()).toEqual(["documents_list","sources_list"]);
  });
  it("SIMULATED: a delayed list snapshot cannot downgrade a document save acknowledged during refresh",async()=>{
    render(<ArchivedLibrarySpace/>);const user=userEvent.setup();await user.click(await screen.findByRole("button",{name:"样板.txt · 文档"}));
    const textbox=await screen.findByRole("textbox",{name:"文档草稿"});fireEvent.compositionStart(textbox);
    act(()=>{(textbox as HTMLElement&{editor:Editor}).editor.commands.setContent({type:"doc",content:[{type:"paragraph",content:[{type:"text",text:"保存中的新正文"}]}]},{emitUpdate:true});});
    const served=bridge.call.getMockImplementation()!;let release!:(value:unknown)=>void,first=true;let latest=doc;
    bridge.call.mockImplementation(async(op,payload)=>{
      if(op==="documents_list"){if(first){first=false;return new Promise(resolve=>{release=resolve;});}return {documents:[latest],next_cursor:null,snapshot_count:1};}
      if(op==="document_draft"){latest={...doc,title:"刚保存的标题",version:2,editor_json:payload.body.editor_json};return latest;}
      return served(op,payload);
    });
    await user.click(screen.getByRole("button",{name:"刷新资料列表"}));fireEvent.compositionEnd(textbox);await user.click(screen.getByRole("button",{name:"保存草稿"}));
    await screen.findByRole("button",{name:"刚保存的标题 · 文档"});
    await act(async()=>release({documents:[doc],next_cursor:null,snapshot_count:1}));
    expect(screen.getByRole("button",{name:"刚保存的标题 · 文档"})).toBeInTheDocument();expect(textbox).toHaveTextContent("保存中的新正文");
  });
  it("SIMULATED: object navigation does not invent a selected source or document", async () => {
    const {rerender} = render(<ArchivedLibrarySpace navigation={{section:"anchors",sequence:1}} />);
    expect(screen.getByText(/请先选择实际来源原件/)).toBeInTheDocument();
    rerender(<ArchivedLibrarySpace navigation={{section:"versions",sequence:2}} />);
    expect(screen.getByLabelText("文档版本导航")).toHaveFocus();
    expect(screen.getByText(/请先选择已保存文档/)).toBeInTheDocument();
    expect(bridge.call.mock.calls.some(([operation])=>operation==="document_get" || operation==="document_version" || operation==="document_restore")).toBe(false);
    await screen.findByRole("button", {name:"样板.txt · 文档"});
  });
  it("SIMULATED: keeps independent dirty drafts when switching between document tabs", async () => {
    const other = { ...doc, document_id: "doc_other", title: "第二份笔记", source_id: null, source_revision: null,
      editor_json: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "第二份正文" }] }] },
      text_projection: "第二份正文" };
    const records = new Map<string, Record<string, unknown>>([[doc.document_id, doc], [other.document_id, other]]);
    bridge.call.mockImplementation(async (operation: string, payload: Record<string, unknown>) => {
      if (operation === "sources_list") return { sources: [source] };
      if (operation === "documents_list") return { documents: [...records.values()] };
      if (operation === "document_get") return records.get(String(payload.document_id));
      if (operation === "document_draft") {
        const id = String(payload.document_id), current = records.get(id)!;
        const saved = { ...current, version: Number(current.version) + 1, editor_json: (payload.body as Record<string, unknown>).editor_json };
        records.set(id, saved); return saved;
      }
      if (operation === "anchors_list") return { anchors: [] };
      if (operation === "source_original") return { source_id: source.source_id, name: source.original_name, media_type: "text/plain", sha256: hash, content_base64: Buffer.from("原文样板").toString("base64") };
      throw new Error(operation);
    });
    const user = userEvent.setup();
    render(<ArchivedLibrarySpace />);
    await user.click(await screen.findByRole("button", { name: "样板.txt · 文档" }));
    await user.click(await screen.findByRole("button", { name: "第二份笔记 · 文档" }));
    const tabs = screen.getByRole("tablist", { name: "已打开文档标签" });
    expect(within(tabs).getAllByRole("tab")).toHaveLength(2);
    const secondTab = within(tabs).getByRole("tab", { name: /第二份笔记/ });
    expect(secondTab).toHaveAttribute("aria-selected", "true");
    const editor = screen.getByRole("textbox", { name: "文档草稿" });
    fireEvent.compositionStart(editor);
    act(() => { (editor as HTMLElement & { editor: Editor }).editor.commands.setContent({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "第二份未保存正文" }] }] }, { emitUpdate: true }); });
    const firstTab = within(tabs).getByRole("tab", { name: /样板.txt/ });
    await user.click(firstTab);
    expect(firstTab).toHaveAttribute("aria-selected", "true");
    expect(await screen.findByRole("textbox", { name: "文档草稿" })).toHaveTextContent("已保存笔记");
    expect(secondTab).toHaveTextContent("未保存");
    await user.click(secondTab);
    expect(secondTab).toHaveAttribute("aria-selected", "true");
    expect(await screen.findByRole("textbox", { name: "文档草稿" })).toHaveTextContent("第二份未保存正文");
    expect(bridge.call.mock.calls.filter(([operation]) => operation === "document_get")).toHaveLength(4);
    await user.click(within(tabs).getByRole("button", { name: "关闭文档标签 第二份笔记" }));
    const dialog = screen.getByRole("alertdialog");
    expect(within(dialog).getByText(/关闭后将丢失未保存的草稿/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "关闭标签" }));
    await waitFor(() => expect(screen.queryByRole("tab", { name: /第二份笔记/ })).not.toBeInTheDocument());
    expect(records.get("doc_other")?.text_projection).toBe("第二份正文");
  });
  it("SIMULATED: shows an identity-bound original and derived draft side by side with separate hashes", async () => {
    render(<ArchivedLibrarySpace />);
    await userEvent.setup().click(await screen.findByRole("button", {name:"样板.txt · 文档"}));
    const split = screen.getByRole("region", {name:"原件与派生文档并排阅读"});
    const reader = within(split);
    // The pair renders from two fetches that land in different commits: the derived document
    // arrives with the click, the identity block only once the original's own read resolves.
    // Every one of these therefore awaits its own element; the assertions themselves are
    // unchanged. CI's desktop-build job runs this suite on slower scheduling and was failing
    // here on `来源版本` while the same file was green locally.
    expect(await reader.findByRole("article", {name:"关联原件（只读）"})).toBeInTheDocument();
    expect(await reader.findByRole("textbox", {name:"文档草稿"})).toHaveTextContent("已保存笔记");
    expect(await reader.findByText(/来源：样板.txt · 文档第 1 版/)).toBeInTheDocument();
    expect(await reader.findByRole("button",{name:"查看诊断：关联原件身份"})).toBeInTheDocument();
    const diagnostics = renderHook(useDiagnostics);
    await userEvent.setup().click(reader.getByRole("button",{name:"查看诊断：关联原件身份"}));
    expect(diagnostics.result.current[0].payload).toEqual({source_id:doc.source_id,source_revision:hash,sha256:hash});
    expect(await within(reader.getByRole("article",{name:"派生文档与版本核验"})).findByText(`文档第 ${doc.version} 版`)).toBeInTheDocument();
    await userEvent.setup().click(reader.getByRole("button",{name:"查看诊断：文档内容详细信息"}));
    expect(diagnostics.result.current[0].payload).toEqual({document_id:doc.document_id,version:doc.version,content_sha256:doc.content_sha256});
    expect(reader.queryByText(doc.content_sha256)).not.toBeInTheDocument();
    expect(await reader.findByLabelText("并排原件正文")).toHaveTextContent("原文样板");
  });
  it("SIMULATED: refuses to pair an original when the document source revision differs", async () => {
    doc = {...doc, source_revision:"f".repeat(64)};
    const user = userEvent.setup();
    render(<ArchivedLibrarySpace />);
    await user.click(await screen.findByRole("button", {name:"样板.txt · 文档"}));
    const split = screen.getByRole("region", {name:"原件与派生文档并排阅读"});
    expect(await within(split).findByText(/原件读取失败、身份不匹配或未绑定/)).toBeInTheDocument();
    expect(within(split).queryByLabelText("并排原件正文")).not.toBeInTheDocument();
    expect(within(split).getByRole("textbox", {name:"文档草稿"})).toHaveTextContent("已保存笔记");
  });
  it("SIMULATED: reads historical text and revision basis without restoring or replacing the current draft", async () => {
    const previous = bridge.call.getMockImplementation()!;
    bridge.call.mockImplementation((operation: string, payload: Record<string, unknown>) => operation === "document_version" ? Promise.resolve({ ...doc, version: 1, text_projection: "历史正文独立保存", revision_basis: { rationale: "核对原件后修正年份", reference_version: 1 } }) : previous(operation, payload));
    render(<ArchivedLibrarySpace />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "样板.txt · 文档" }));
    await user.click(screen.getByRole("button", { name: "只读查看历史版本" }));
    expect(await screen.findByText("历史正文独立保存")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "文档草稿" })).toHaveTextContent("已保存笔记");
    // The revision basis is reachable verbatim through diagnostics instead of being printed inline.
    const debug = vi.spyOn(console, "debug").mockImplementation(() => {}); const diagnostics = renderHook(useDiagnostics);
    await user.click(screen.getByRole("button", { name: /历史修订依据/ }));
    expect(diagnostics.result.current.map(entry => [null, entry.label, entry.payload]).some(([, label, payload]) => label === "历史修订依据" && JSON.stringify(payload).includes("核对原件后修正年份"))).toBe(true);
    expect(screen.queryByText(/核对原件后修正年份/)).not.toBeInTheDocument();
    expect(debug).not.toHaveBeenCalled(); debug.mockRestore();
    expect(bridge.call.mock.calls.some(([operation]) => operation === "document_restore" || operation === "document_draft")).toBe(false);
  });
  it("SIMULATED: historical Inspector preserves dirty editor and only uses the actual returned hash", async () => {
    const previous = bridge.call.getMockImplementation()!;
    const historicalHash = "b".repeat(64);
    // The immutable historical hash may differ only for a distinct saved version.
    doc={...doc,version:2};
    bridge.call.mockImplementation((op: string, payload: Record<string, unknown>) => op === "document_version"
      ? Promise.resolve({...doc, version:payload.version, content_sha256: historicalHash, source_id: null, source_revision: null}) : previous(op, payload));
    const onInspect = vi.fn(); render(<ArchivedLibrarySpace onInspect={onInspect} />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", {name:"样板.txt · 文档"}));
    const textbox = screen.getByRole("textbox", {name:"文档草稿"});
    fireEvent.compositionStart(textbox);
    act(() => {(textbox as HTMLElement & {editor:Editor}).editor.commands.setContent({type:"doc",content:[{type:"paragraph",content:[{type:"text",text:"历史检查保持未保存草稿"}]}]},{emitUpdate:true});});
    await screen.findByText(/尚未保存 · 当前已保存版本/);
    onInspect.mockClear(); bridge.call.mockClear();
    await user.click(screen.getByRole("button", {name:"只读查看历史版本"}));
    await waitFor(() => expect(onInspect).toHaveBeenCalledWith(expect.objectContaining({version:"1", lifecycle:expect.stringContaining("历史版本"), identityDetails:{document_id:doc.document_id,version:1,content_sha256:historicalHash,source_id:null,source_revision:null,raw_sha256:null}}),undefined));
    expect(onInspect.mock.calls.at(-1)![0].detail).not.toContain(historicalHash);
    expect(onInspect.mock.calls.at(-1)![0].rawSha256).toBeUndefined();
    expect(onInspect.mock.calls.at(-1)![0].review).toBeUndefined();
    expect(screen.getByRole("textbox", {name:"文档草稿"})).toBe(textbox);
    expect(textbox).toHaveTextContent("历史检查保持未保存草稿");
    expect(bridge.call.mock.calls.some(([op]) => op === "document_draft" || op === "document_restore")).toBe(false);
  });
  it("SIMULATED: late historical response cannot replace a new document Inspector", async () => {
    const previous = bridge.call.getMockImplementation()!;
    let complete!: (value: unknown) => void;
    const other = {...doc, document_id:"other_history_doc", title:"其他历史目标"};
    bridge.call.mockImplementation((op: string, payload: Record<string, unknown>) => {
      if (op === "documents_list") return Promise.resolve({documents:[doc, other]});
      if (op === "document_get" && payload.document_id === other.document_id) return Promise.resolve(other);
      if (op === "document_version") return new Promise(resolve => {complete = resolve;});
      return previous(op, payload);
    });
    const onInspect = vi.fn(); render(<ArchivedLibrarySpace onInspect={onInspect} />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", {name:"样板.txt · 文档"}));
    await user.click(screen.getByRole("button", {name:"只读查看历史版本"}));
    await user.click(screen.getByRole("button", {name:"其他历史目标 · 文档"}));
    await waitFor(() => expect(onInspect.mock.calls.at(-1)![0].identityDetails).toMatchObject({document_id:other.document_id,version:other.version,content_sha256:other.content_sha256,source_id:other.source_id,source_revision:other.source_revision}));
    const count = onInspect.mock.calls.length;
    await act(async () => {complete({...doc, text_projection:"不得覆盖的新旧回包"});});
    expect(onInspect).toHaveBeenCalledTimes(count);
    expect(screen.queryByText("不得覆盖的新旧回包")).not.toBeInTheDocument();
  });
  it("SIMULATED: mismatched historical identity leaves the current Inspector intact", async () => {
    const previous = bridge.call.getMockImplementation()!;
    bridge.call.mockImplementation((op: string, payload: Record<string, unknown>) => op === "document_version"
      ? Promise.resolve({...doc, document_id:"wrong-history-id"}) : previous(op, payload));
    const onInspect = vi.fn(); render(<ArchivedLibrarySpace onInspect={onInspect} />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", {name:"样板.txt · 文档"}));
    await waitFor(() => expect(onInspect).toHaveBeenCalled());
    onInspect.mockClear();
    await user.click(screen.getByRole("button", {name:"只读查看历史版本"}));
    await screen.findByText("历史版本未读取，请重试。");
    expect(onInspect).not.toHaveBeenCalled();
    expect(screen.getByRole("textbox", {name:"文档草稿"})).toHaveTextContent("已保存笔记");
  });
  it("SIMULATED: a failed superseded document read cannot stamp the newly opened document", async () => {
    const previous = bridge.call.getMockImplementation()!;
    const slow = { ...doc, document_id: "slow_doc", source_id: null, source_revision: null, title: "慢读取文档" };
    // This race test isolates document_get from another test's changed source revision.
    const selected={...doc,source_id:null,source_revision:null};
    let reject!: (error: unknown) => void;
    bridge.call.mockImplementation((op: string, payload: Record<string, unknown>) => {
      if (op === "documents_list") return Promise.resolve({ documents: [slow, selected] });
      if (op === "document_get" && payload.document_id === slow.document_id) return new Promise((_, fail) => { reject = fail; });
      if (op === "document_get" && payload.document_id === selected.document_id) return Promise.resolve(selected);
      return previous(op, payload);
    });
    render(<ArchivedLibrarySpace />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "慢读取文档 · 文档" }));
    await user.click(screen.getByRole("button", { name: "样板.txt · 文档" }));
    await screen.findByText("文档已打开。");
    await act(async () => { reject(new Error("superseded read")); });
    expect(screen.queryByText("文档读取未完成；当前内容仍保留。")).not.toBeInTheDocument();
    expect(screen.getByText("文档已打开。")).toBeInTheDocument();
  });
  it("SIMULATED: a second click during an in-flight note creation issues exactly one write", async () => {
    const previous = bridge.call.getMockImplementation()!;
    let resolveCreate!: (value: unknown) => void;let request!:Record<string,unknown>;
    bridge.call.mockImplementation((op: string, payload: Record<string, unknown>) =>
      op === "document_create" ? new Promise((done) => { request=payload;resolveCreate = done; }) : previous(op, payload));
    render(<ArchivedLibrarySpace />);
    const user = userEvent.setup();
    const button = await screen.findByRole("button", { name: "新建原创笔记" });
    await user.click(button);
    expect(button).toBeDisabled();
    fireEvent.click(button);
    await act(async () => { resolveCreate(noteAck(request)); });
    expect(bridge.call.mock.calls.filter(([op]) => op === "document_create")).toHaveLength(1);
  });
  it("does not let a late original creation discard newly edited text",async()=>{
    let complete!:(value:unknown)=>void;let request!:Record<string,unknown>;
    const previous=bridge.call.getMockImplementation()!;
    bridge.call.mockImplementation((op:string,payload:Record<string,unknown>)=>op==="document_create"?new Promise(resolve=>{request=payload;complete=resolve;}):previous(op,payload));
    render(<ArchivedLibrarySpace/>);const user=userEvent.setup();
    await user.click(await screen.findByRole("button",{name:"样板.txt · 文档"}));
    const textbox=await screen.findByRole("textbox",{name:"文档草稿"});
    await user.click(screen.getByRole("button",{name:"新建原创笔记"}));
    fireEvent.compositionStart(textbox);act(()=>{(textbox as HTMLElement & {editor:Editor}).editor.commands.setContent({type:"doc",content:[{type:"paragraph",content:[{type:"text",text:"New unsaved text during request"}]}]},{emitUpdate:true});});
    await screen.findByText(/尚未保存 · 当前已保存版本/);
    await act(async()=>{complete(noteAck(request));});
    expect(screen.getByRole("textbox",{name:"文档草稿"})).toHaveTextContent("New unsaved text during request");
    expect(screen.getByRole("button",{name:"原创笔记 · 文档"})).toBeInTheDocument();
  });
  it("SIMULATED: retries the frozen request after a persisted create loses its ACK without duplicating the note",async()=>{
    const previous=bridge.call.getMockImplementation()!;let calls=0;
    bridge.call.mockImplementation(async(op:string,payload:Record<string,unknown>)=>{
      if(op!=="document_create")return previous(op,payload);
      const saved=noteAck(payload);if(++calls===1)throw new Error("ACK lost after persistence");return saved;
    });
    render(<ArchivedLibrarySpace/>);const user=userEvent.setup();
    await user.click(screen.getByRole("button",{name:"新建原创笔记"}));
    await screen.findByText(/笔记创建结果尚未确认/);
    expect(screen.getByRole("button",{name:"新建原创笔记"})).toBeDisabled();
    const sent=structuredClone(bridge.call.mock.calls.find(([op])=>op==="document_create")![1]);
    await user.click(screen.getByRole("button",{name:"重试同一次笔记创建"}));
    await screen.findByText("原创笔记已建立。");
    expect(createdNotes.size).toBe(1);
    expect(bridge.call.mock.calls.filter(([op])=>op==="document_create").map(([,payload])=>payload)).toEqual([sent,sent]);
    expect(screen.queryByRole("button",{name:"重试同一次笔记创建"})).not.toBeInTheDocument();
  });
  it("SIMULATED: confirms a lost ACK by complete read-only version lookup without another create",async()=>{
    const previous=bridge.call.getMockImplementation()!;
    bridge.call.mockImplementation(async(op:string,payload:Record<string,unknown>)=>{
      if(op!=="document_create")return previous(op,payload);
      noteAck(payload);throw new Error("lost ACK");
    });
    render(<ArchivedLibrarySpace/>);const user=userEvent.setup();
    await user.click(screen.getByRole("button",{name:"新建原创笔记"}));await screen.findByText(/笔记创建结果尚未确认/);
    await user.click(screen.getByRole("button",{name:"检查笔记创建结果"}));await screen.findByText("原创笔记已建立。");
    expect(bridge.call.mock.calls.filter(([op])=>op==="document_create")).toHaveLength(1);
  });
  it("keeps the frozen request when ACK identity, content or readback fails",async()=>{
    const previous=bridge.call.getMockImplementation()!;
    bridge.call.mockImplementation(async(op:string,payload:Record<string,unknown>)=>{
      if(op==="document_create")return noteAck(payload);
      if(op==="document_version")throw new ApiError(403,"read forbidden","unauthorized");
      return previous(op,payload);
    });
    render(<ArchivedLibrarySpace/>);const user=userEvent.setup();
    await user.click(screen.getByRole("button",{name:"新建原创笔记"}));await screen.findByText(/笔记创建结果尚未确认/);
    expect(screen.getByRole("button",{name:"新建原创笔记"})).toBeDisabled();
    bridge.call.mockImplementation(async(op:string,payload:Record<string,unknown>)=>{
      if(op==="document_version")return {...(createdNotes.get(payload.document_id as string) as object),title:"unexpected"};
      return previous(op,payload);
    });
    await user.click(screen.getByRole("button",{name:"检查笔记创建结果"}));
    await waitFor(()=>expect(screen.getByRole("button",{name:"检查笔记创建结果"})).toBeEnabled());
    expect(screen.getByRole("button",{name:"新建原创笔记"})).toBeDisabled();
    expect(screen.queryByText("原创笔记已建立。")).not.toBeInTheDocument();
  });
  it("releases only a definitively refused create, allowing a distinct new request",async()=>{
    const previous=bridge.call.getMockImplementation()!;let calls=0;
    bridge.call.mockImplementation(async(op:string,payload:Record<string,unknown>)=>{
      if(op!=="document_create")return previous(op,payload);
      if(++calls===1)throw new ApiError(403,"forbidden","unauthorized");return noteAck(payload);
    });
    render(<ArchivedLibrarySpace/>);const user=userEvent.setup();
    await user.click(screen.getByRole("button",{name:"新建原创笔记"}));await screen.findByText(/原创笔记创建被明确拒绝/);
    expect(screen.queryByRole("button",{name:"重试同一次笔记创建"})).not.toBeInTheDocument();
    await user.click(screen.getByRole("button",{name:"新建原创笔记"}));await screen.findByText("原创笔记已建立。");
    const ids=bridge.call.mock.calls.filter(([op])=>op==="document_create").map(([,payload])=>payload.body.create_request_id);
    expect(new Set(ids).size).toBe(2);expect(createdNotes.size).toBe(1);
  });
  it("reuses the inspector with the actual saved version and source fingerprint without inventing review", async () => {
    doc = {...doc, source_revision:hash};
    const onInspect = vi.fn(); render(<ArchivedLibrarySpace onInspect={onInspect} />);
    await userEvent.setup().click(await screen.findByRole("button", { name: "样板.txt · 文档" }));
    await waitFor(() => expect(onInspect).toHaveBeenCalledWith(expect.objectContaining({ version: "1", rawSha256: undefined }), { reveal: false }));
    const target = onInspect.mock.calls.at(-1)![0];
    expect(target.identityDetails).toEqual({document_id:doc.document_id,version:doc.version,content_sha256:doc.content_sha256,source_id:source.source_id,source_revision:hash});
    expect(target.detail).not.toContain(doc.document_id);
    expect(target.detail).not.toContain(hash);
    expect(target.detail).toContain("已关联原件；原件和文档版本分别保留");
    expect(target.detail).toContain("保存不代表内容已被证实");
    expect(target.lifecycle).toContain("内容审核需另行确认");
    expect(target.review).toBeUndefined();
  });
  it.each(["document_get","document_restore"])("preserves edits begun while %s is pending",async(operation)=>{
    let complete!:(value:unknown)=>void;
    const previous=bridge.call.getMockImplementation()!;
    const other={...doc,document_id:"late-read",title:"late reader"};
    bridge.call.mockImplementation((op:string,payload:Record<string,unknown>)=>{
      if(op==="documents_list")return Promise.resolve({documents:[doc,other]});
      if(op===operation&&(op!=="document_get"||payload.document_id==="late-read"))return new Promise(resolve=>{complete=resolve;});
      return previous(op,payload);
    });
    render(<ArchivedLibrarySpace/>);const user=userEvent.setup();
    await user.click(await screen.findByRole("button",{name:"样板.txt · 文档"}));
    const textbox=await screen.findByRole("textbox",{name:"文档草稿"});
    await user.click(screen.getByRole("button",{name:operation==="document_get"?"late reader · 文档":"读取并恢复版本"}));
    fireEvent.compositionStart(textbox);act(()=>{(textbox as HTMLElement & {editor:Editor}).editor.commands.setContent({type:"doc",content:[{type:"paragraph",content:[{type:"text",text:"Preserved while read pending"}]}]},{emitUpdate:true});});
    await screen.findByText(/尚未保存 · 当前已保存版本/);
    await act(async()=>{complete(operation==="document_get"?other:{...doc,version:2});});
    expect(screen.getByRole("textbox",{name:"文档草稿"})).toHaveTextContent("Preserved while read pending");
  });
  it("saves an explicitly selected revision basis without requiring check execution",async()=>{
    const base=bridge.call.getMockImplementation();
    bridge.call.mockImplementation(async(op:string,payload:Record<string,unknown>)=>{
      if(op==="document_checks")return {document_id:doc.document_id,version:1,content_sha256:hash,historical:false,default_status:"unverified",checks_capped:false,next_offset:null,checks:[{check_id:"check1",document_id:doc.document_id,version:1,content_sha256:hash,dimension:"recognition_fidelity",provider_mode:"manual",status:"uncertain",actor:"human",execution_verified:false,execution_state:"recorded"}]};
      return base?.(op,payload);
    });
    render(<ArchivedLibrarySpace/>);const user=userEvent.setup();
    await user.click(await screen.findByRole("button",{name:"样板.txt · 文档"}));
    await screen.findByText(/不确定 · 手动记录/);
    await user.type(screen.getByLabelText("下一次修订理由"),"修订说明");await user.click(screen.getByRole("button",{name:"用于下一次修订"}));
    await user.click(screen.getByRole("button",{name:"保存草稿"}));
    await waitFor(()=>expect(bridge.call).toHaveBeenCalledWith("document_draft",{document_id:doc.document_id,body:{expected_version:1,editor_json:expect.anything(),revision_basis:{rationale:"修订说明",reference_version:1,check_id:"check1"}}}));
  });
  it("SIMULATED P02-P03 independent inspiration/experience note can create, save and reopen without teaching",async()=>{
    await import("../components/DocumentEditor"); // prewarm lazy module in isolated JSDOM, not change production behavior.
    let stored:Awaited<ReturnType<typeof noteAck>>|undefined;
    const base=bridge.call.getMockImplementation();
    bridge.call.mockImplementation(async(op:string,payload:Record<string,unknown>)=>{
      if(op==="sources_list")return {sources:[]};
      if(op==="documents_list")return {documents:stored?[stored]:[],snapshot_count:stored?1:0,next_cursor:null};
      if(op==="document_create"){stored=noteAck(payload);return structuredClone(stored);}
      if(op==="document_get"||op==="document_version"){if(!stored||payload.document_id!==stored.document_id)throw new Error("unknown direct note");return structuredClone(stored);}
      if(op==="document_draft"){
        if(!stored||payload.document_id!==stored.document_id)throw new Error("wrong independent note identity");
        const body=payload.body as {expected_version:number;editor_json:typeof doc.editor_json};
        expect(body.expected_version).toBe(stored.version);
        const text=body.editor_json.content[0].content[0].text;
        stored={...stored,version:stored.version+1,editor_json:structuredClone(body.editor_json),text_projection:text,content_sha256:createHash("sha256").update(JSON.stringify(body.editor_json)).digest("hex"),blocks:[{block_id:body.editor_json.content[0].attrs.block_id,kind:"paragraph",ordinal:0,node_json:body.editor_json.content[0],text_projection:text,codec_status:"known"}]};
        return structuredClone(stored);
      }
      return base?.(op,payload);
    });
    const open=vi.fn(),user=userEvent.setup();
    const library=render(<CanonicalLibrarySpace purpose="library" onOpenDocument={open}/>);
    await screen.findByText(/灵感、经验或阶段成果可直接新建笔记/);
    await user.click(screen.getByRole("button",{name:"新建笔记"}));
    await waitFor(()=>expect(open).toHaveBeenCalledWith(stored?.document_id));
    expect(stored?.source_id).toBeNull();expect(stored?.source_revision).toBeNull();
    const id=stored!.document_id;library.unmount();
    const body=render(<CanonicalLibrarySpace purpose="reader" initialDocumentId={id}/>);
    const textbox=await screen.findByRole("textbox",{name:"文档草稿"});
    const noteText="灵感：记录方案试错及可复用经验";
    fireEvent.compositionStart(textbox);
    act(()=>{(textbox as HTMLElement & {editor:Editor}).editor.commands.setContent({type:"doc",content:[{type:"paragraph",content:[{type:"text",text:noteText}]}]},{emitUpdate:true});});
    fireEvent.compositionEnd(textbox);
    await user.click(screen.getByRole("button",{name:"保存草稿"}));
    await waitFor(()=>expect(stored?.version).toBe(2));
    expect(stored).toMatchObject({document_id:id,version:2,source_id:null,source_revision:null,text_projection:noteText});
    body.unmount();render(<CanonicalLibrarySpace purpose="reader" initialDocumentId={id}/>);
    expect(await screen.findByRole("textbox",{name:"文档草稿"})).toHaveTextContent(noteText);
    expect(bridge.call.mock.calls.filter(([op])=>op==="document_create")).toHaveLength(1);
    expect(bridge.call.mock.calls.filter(([op])=>op==="document_draft")).toHaveLength(1);
    expect(bridge.call.mock.calls.some(([op])=>/teaching|course|assessment|learning.*(?:create|record|write)|anchor_create|machine_answer/.test(String(op)))).toBe(false);
  });
  it("creates and edits an original note without source or review prerequisites", async()=>{
    const originalDoc={...doc,source_id:null,source_revision:null,title:"原创笔记"};
    const base=bridge.call.getMockImplementation();
    bridge.call.mockImplementation(async(op:string,payload:Record<string,unknown>)=>{
      if(op==="sources_list")return {sources:[]};
      if(op==="documents_list")return {documents:[]};
      if(op==="document_create")return noteAck(payload);
      if(op==="document_draft")return {...originalDoc,version:2,editor_json:(payload.body as Record<string,unknown>).editor_json};
      return base?.(op,payload);
    });
    render(<ArchivedLibrarySpace/>);
    await userEvent.setup().click(screen.getByRole("button",{name:"新建原创笔记"}));
    expect(await screen.findByLabelText("文档草稿编辑器")).toBeInTheDocument();
    expect(screen.queryByRole("button",{name:"引用当前页"})).not.toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("button",{name:"保存草稿"}));
    await waitFor(()=>expect(bridge.call).toHaveBeenCalledWith("document_draft",expect.anything()));
    expect(bridge.call).toHaveBeenCalledWith("document_create",{body:{create_request_id:expect.stringMatching(/^note_/),title:"原创笔记",editor_json:{type:"doc",content:[{type:"paragraph",attrs:{block_id:expect.any(String)}}]}}});
    expect(bridge.call.mock.calls.some(([op])=>op==="anchor_create"||op==="machine_answer")).toBe(false);
  });
  it("keeps the readback provenance folded and never upgrades an unverified locator",async()=>{
    const previous=bridge.call.getMockImplementation()!;
    bridge.call.mockImplementation(async(op:string,payload:Record<string,unknown>)=>op==="anchors_list"?{anchors:[{anchor_id:"anchor_unverified",source_id:source.source_id,source_revision:hash,position:JSON.stringify({type:"text",start:0,end:12}),location_status:"unverified"}]}:previous(op,payload));
    render(<ArchivedLibrarySpace/>);
    await userEvent.setup().click(await screen.findByRole("button",{name:"样板.txt"}));
    expect(await screen.findByRole("button",{name:"正文 · 字节 0–12 · 定位未核实"})).toBeInTheDocument();
    const evidence=screen.getByRole("complementary",{name:"来源版本证据"});
    expect(evidence).toHaveTextContent("原件内容与保存记录一致");
    expect(evidence).not.toHaveTextContent(hash);
    const diagnostics=renderHook(useDiagnostics);
    await userEvent.setup().click(within(evidence).getByRole("button",{name:"查看诊断：原件与来源详细信息"}));
    expect(diagnostics.result.current[0].payload).toEqual({source_id:source.source_id,source_revision:source.source_revision,sha256:hash});
    expect(screen.getByRole("button",{name:"正文 · 字节 0–12 · 定位未核实"})).toBeEnabled();
  });
  it.each([6,26])("SIMULATED: imports a %i MiB original without invoking conversion",async(size)=>{
    const previous=bridge.call.getMockImplementation()!;
    bridge.call.mockImplementation(async(op:string,payload:Record<string,unknown>)=>op==="source_import"?{source_id:"fixture-import",sha256:createHash("sha256").update(Buffer.from((payload.body as {content_base64:string}).content_base64,"base64")).digest("hex"),duplicate:false}:previous(op,payload));
    render(<ArchivedLibrarySpace/>);
    const raw=new Uint8Array(size*1024*1024);
    const file=new File([raw],"fixture.mp3");
    Object.defineProperty(file,"arrayBuffer",{value:async()=>raw.buffer});
    await userEvent.setup().upload(screen.getByLabelText("导入原件"),file);
    await waitFor(()=>expect(screen.getByLabelText("导入结果")).toHaveTextContent("原件已保留；转换尚未执行"),{timeout:12000});
    const call=bridge.call.mock.calls.find(([op])=>op==="source_import")!;
    expect(atob(call[1].body.content_base64).length).toBe(raw.byteLength);
    expect(bridge.call.mock.calls.some(([op])=>op==="job_enqueue"||op==="job_execute")).toBe(false);
  },15000);
  it.each(["wrong hash","missing duplicate","blank source"])("SIMULATED rejects an unverified import receipt: %s",async(reason)=>{
    const diagnostics=renderHook(useDiagnostics);
    const previous=bridge.call.getMockImplementation()!;
    bridge.call.mockImplementation(async(op:string,payload:Record<string,unknown>)=>op==="source_import"
      ? {source_id:reason==="blank source"?"   ":"fixture-import",sha256:reason==="wrong hash"?"0".repeat(64):hash,...(reason==="missing duplicate"?{}:{duplicate:false})}
      : previous(op,payload));
    render(<ArchivedLibrarySpace/>);
    const file=new File(["原文样板"],"fixture.txt");Object.defineProperty(file,"arrayBuffer",{value:async()=>new TextEncoder().encode("原文样板").buffer});
    await userEvent.setup().upload(screen.getByLabelText("导入原件"),file);
    await waitFor(()=>expect(screen.getByLabelText("导入结果")).toHaveTextContent(/未确认，请保留原件/));
    expect(screen.getByLabelText("导入结果")).not.toHaveTextContent("原件已保留");
    expect(bridge.call.mock.calls.filter(([op])=>op==="sources_list")).toHaveLength(1);
    expect(screen.getByRole("alert")).not.toHaveTextContent(/source_id|sha256|duplicate|SHA-256/);
    fireEvent.click(screen.getByRole("button",{name:"查看诊断：原件导入错误详细信息"}));
    expect(diagnostics.result.current[0].payload).toMatchObject({name:"Error",message:expect.stringContaining("导入回执")});
    expect(bridge.call.mock.calls.filter(([op])=>op==="source_import")).toHaveLength(1);
    expect(bridge.call.mock.calls.some(([op])=>op==="job_enqueue"||op==="job_execute")).toBe(false);
  });
  it.each([409,504])("SIMULATED: import failures retain original status, bytes and an uncertain outcome (%s)",async status=>{
    const previous=bridge.call.getMockImplementation()!,error=new ApiError(status,"IMPORT_FAILURE /workspace/source");
    // Deliberately inject an unknown external code at the error boundary, retaining the actual Error instance.
    Object.assign(error,{code:"unexpected"});
    bridge.call.mockImplementation((op:string,payload:Record<string,unknown>)=>op==="source_import"?Promise.reject(error):previous(op,payload));
    const diagnostics=renderHook(useDiagnostics);render(<ArchivedLibrarySpace/>);
    const file=new File(["原文样板"],"fixture.txt");Object.defineProperty(file,"arrayBuffer",{value:async()=>new TextEncoder().encode("原文样板").buffer});
    await userEvent.setup().upload(screen.getByLabelText("导入原件"),file);
    const alert=await screen.findByRole("alert");expect(alert).toHaveTextContent("导入成功仍待确认");expect(alert).not.toHaveTextContent(error.message);if(status===409)expect(alert).toHaveTextContent("冲突");
    const imports=bridge.call.mock.calls.filter(([op])=>op==="source_import");expect(imports).toHaveLength(1);expect(imports[0][1]).toEqual({body:{name:"fixture.txt",content_base64:Buffer.from("原文样板").toString("base64")}});
    expect(bridge.call.mock.calls.some(([op])=>op==="job_enqueue"||op==="job_execute")).toBe(false);
    fireEvent.click(screen.getByRole("button",{name:"查看诊断：原件导入错误详细信息"}));expect(diagnostics.result.current[0].payload).toMatchObject({status,code:"unexpected",message:"IMPORT_FAILURE [本地路径]"});expect(bridge.call.mock.calls.filter(([op])=>op==="source_import")).toHaveLength(1);
  });
  it("SIMULATED preserves confirmed custody when the following list refresh fails",async()=>{
    const previous=bridge.call.getMockImplementation()!;let imported=false;
    bridge.call.mockImplementation(async(op:string,payload:Record<string,unknown>)=>{
      if(op==="source_import"){imported=true;return {source_id:"fixture-import",sha256:hash,duplicate:true};}
      if(imported&&op==="sources_list")throw new Error("SIMULATED refresh failed");
      return previous(op,payload);
    });
    render(<ArchivedLibrarySpace/>);
    const file=new File(["原文样板"],"fixture.txt");Object.defineProperty(file,"arrayBuffer",{value:async()=>new TextEncoder().encode("原文样板").buffer});
    await userEvent.setup().upload(screen.getByLabelText("导入原件"),file);
    await waitFor(()=>expect(screen.getByLabelText("导入结果")).toHaveTextContent("原件已保留；转换尚未执行"));
    expect(await screen.findByText(/列表刷新失败/)).toBeInTheDocument();
  });
  it("reports oversized import as not imported instead of conversion success",async()=>{
    render(<ArchivedLibrarySpace/>);
    const file=new File([new Uint8Array(64*1024*1024+1)],"large.xlsx");
    await userEvent.setup().upload(screen.getByLabelText("导入原件"),file);
    expect(await screen.findByLabelText("导入结果")).toHaveTextContent("未导入：超过大小上限");
    expect(bridge.call.mock.calls.some(([operation])=>operation==="source_import")).toBe(false);
  });
  it("rejects original source identity mismatch even when returned bytes and SHA match",async()=>{
    const previous=bridge.call.getMockImplementation()!;
    bridge.call.mockImplementation(async(op:string,payload:Record<string,unknown>)=>{
      const result=await previous(op,payload);
      return op==="source_original"?{...result,source_id:"another-source"}:result;
    });
    render(<ArchivedLibrarySpace/>);
    await userEvent.setup().click(await screen.findByRole("button",{name:"样板.txt"}));
    expect(await screen.findByRole("alert")).toHaveTextContent("原件版本核对未完成");
    expect(screen.queryByLabelText("原件正文")).not.toBeInTheDocument();
  });
  it("fails closed with a specific stage when WebView has no Web Crypto",async()=>{
    vi.stubGlobal("crypto",{});
    render(<ArchivedLibrarySpace/>);
    await userEvent.setup().click(await screen.findByRole("button",{name:"样板.txt"}));
    expect(await screen.findByRole("alert")).toHaveTextContent("原件字节核验未完成");
    expect(screen.queryByLabelText("原件正文")).not.toBeInTheDocument();
  });
  it("reads the exact real WebDriver source/original/empty-anchor DTO shapes through generated validation",async()=>{
    const realSource={source_id:"src_0c797d79499de2016ce7eceb",source_revision:"b9fe434a61ec006d638253664b058b05eda6ecec1e4a7ec4964da04138785d14",sha256:"b9fe434a61ec006d638253664b058b05eda6ecec1e4a7ec4964da04138785d14",original_name:"WebDriver证据.txt",imported_at:"2026-10-05 10:19:34"};
    const realOriginal={source_id:realSource.source_id,name:realSource.original_name,sha256:realSource.sha256,media_type:"text/plain",content_base64:"5Lit5paHIFdlYkRyaXZlciDljp/mlofor4Hmja4gR29sZGVuIG5hdGl2ZSB3aW5kb3cgNDIuCg=="};
    bridge.call.mockImplementation(async(op:string)=>{
      if(op==="sources_list")return assertCoreDto("SourcesListDto",{sources:[realSource]});
      if(op==="documents_list")return assertCoreDto("DocumentsListDto",{documents:[],next_cursor:null,snapshot_count:0});
      if(op==="source_original")return assertCoreDto("OriginalDto",realOriginal);
      if(op==="anchors_list")return assertCoreDto("AnchorsListDto",{anchors:[]});
      if(op==="capabilities_list")return {};
      if(op==="workspace_backups")return {backups:[]};
      throw new Error(op);
    });
    render(<ArchivedLibrarySpace/>);
    await userEvent.setup().click(await screen.findByRole("button",{name:"WebDriver证据.txt"}));
    expect(await screen.findByLabelText("原件正文")).toHaveTextContent("中文 WebDriver 原文证据 Golden native window 42.");
    expect(screen.getByText("此来源尚无引用记录。")).toBeInTheDocument();
  });
  it("exports only to the product-owned directory and reports its real save receipt", async () => {
    render(<ArchivedLibrarySpace />);
    const user=userEvent.setup();
    await user.click(await screen.findByRole("button",{name:"样板.txt"}));
    await user.click(await screen.findByRole("button",{name:"Markdown 导出到产品资料目录"}));
    await waitFor(()=>expect(bridge.call).toHaveBeenCalledWith("document_export_save",{document_id:"doc_test",format:"markdown",expected_version:doc.version,expected_content_sha256:doc.content_sha256}));
    expect(await screen.findByText(/已导出到产品资料目录/)).toHaveTextContent("外部应用读取仍需单独验证");
  });
  it("refuses an export whose save receipt does not agree with the export it just proved", async () => {
    // The save receipt is a second, independent answer about the same bytes. A directory that
    // cannot be named, or a version that is not the exported one, means the product has not
    // exported what it claimed - so nothing may be presented as exported.
    for (const broken of [{files:["document.md"]}, {directory:"exports/doc_test/markdown/version-1",files:["document.md"]}]) {
      const served = bridge.call.getMockImplementation()!;
      bridge.call.mockImplementation(async(op:string,payload:Record<string,unknown>)=>
        op==="document_export_save" ? broken : served(op,payload));
      const view = render(<ArchivedLibrarySpace />);
      const user = userEvent.setup();
      await user.click(await screen.findByRole("button",{name:"样板.txt"}));
      await user.click(await screen.findByRole("button",{name:"Markdown 导出到产品资料目录"}));
      expect(await screen.findByText(/导出未确认/)).toBeInTheDocument();
      expect(screen.queryByText(/已导出到产品资料目录/)).not.toBeInTheDocument();
      view.unmount();
    }
  });
  it("bounds the source navigation DOM while allowing later originals to be reached", async () => {
    const sources=Array.from({length:501},(_,index)=>({...source,source_id:`src_${index}`,original_name:`source-${index}.txt`}));
    bridge.call.mockImplementation(async(operation:string)=>operation==="sources_list"?{sources}:{documents:[]});
    render(<ArchivedLibrarySpace/>);
    await screen.findByRole("button",{name:"source-0.txt"});
    expect(screen.queryByRole("button",{name:"source-30.txt"})).not.toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("button",{name:"下一组原件"}));
    expect(screen.getByRole("button",{name:"source-30.txt"})).toBeInTheDocument();
    expect(screen.queryByRole("button",{name:"source-0.txt"})).not.toBeInTheDocument();
  });
  it("reads hashed original, records a canonical reference and restores by optimistic version", async () => {
    render(<ArchivedLibrarySpace />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "样板.txt" }));
    expect(await screen.findByLabelText("原件正文")).toHaveTextContent("原文样板");
    expect(await screen.findByRole("textbox", { name: "文档草稿" })).toHaveTextContent("已保存笔记");
    await user.click(screen.getByRole("button", { name: "引用当前页" }));
    await waitFor(() => expect(bridge.call).toHaveBeenCalledWith("anchor_create", expect.objectContaining({ source_id: "src_test", body: expect.objectContaining({ revision: hash }) })));
    await user.click(screen.getByRole("button", { name: "保存草稿" }));
    await waitFor(() => expect(bridge.call).toHaveBeenCalledWith("document_draft", expect.objectContaining({ document_id: "doc_test", body: expect.objectContaining({ expected_version: 1 }) })));
    await user.click(screen.getByRole("button", { name: "读取并恢复版本" }));
    await waitFor(() => expect(bridge.call).toHaveBeenCalledWith("document_restore", expect.objectContaining({ body: expect.objectContaining({ expected_version: 2, restore_version: 1 }) })));
    expect(await screen.findByText(/恢复为新版本/)).toBeInTheDocument();
  });
  it("rejects altered original bytes instead of displaying false provenance", async () => {
    bridge.call.mockImplementation(async (operation: string) => operation === "sources_list" ? { sources: [source] }
      : operation === "documents_list" ? { documents: [] }
      : operation === "anchors_list" ? { anchors: [] }
      : { source_id:source.source_id,name:source.original_name,sha256: hash, content_base64: btoa("altered"), media_type: "text/plain" });
    render(<ArchivedLibrarySpace />);
    await userEvent.setup().click(await screen.findByRole("button", { name: "样板.txt" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("原件字节核验未完成");
    expect(screen.queryByLabelText("原件正文")).not.toBeInTheDocument();
  });
});

import {futureHostFixture,HOST_FIXTURE_SCOPE} from "../test/futureHostFixture";
it("future library seam observes actual directory focus without claiming fixed-body read or changing navigation",async()=>{
 const h=await futureHostFixture(),read=vi.fn(()=>true);
 bridge.call.mockReset().mockImplementation(async(op)=>op==="sources_list"?{sources:[source]}:op==="documents_list"?{documents:[doc],next_cursor:null,snapshot_count:1}:Promise.reject(new Error(op)));
 render(h.wrap(<MaterialVisit><CanonicalLibrarySpace purpose="library" futureHostActive onReadSource={read}/></MaterialVisit>));
 const original=await screen.findByRole("button",{name:/^打开原件 样板.txt/});
 h.spy.mockClear();fireEvent.focus(original);
 const summary=document.querySelector("details.future-host-plans");
 expect(summary?.parentElement).toBe(screen.getByRole("region",{name:"已保存内容列表"}));
 expect(original.compareDocumentPosition(summary!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
 const c=h.spy.mock.calls.at(-1)![1];expect(c).toMatchObject({page:"P02",anchor:"library.originalInspector",scope:HOST_FIXTURE_SCOPE,objectScope:HOST_FIXTURE_SCOPE,object:{kind:"source",id:source.source_id,version:{state:"not-read"},readFacts:{declaredRevision:source.source_revision}}});
 expect(h.spy.mock.results.at(-1)!.value).toMatchObject({authorized:false,renderSlot:false});
 expect(read).not.toHaveBeenCalled();expect(h.call).toHaveBeenCalledTimes(1);expect(bridge.call.mock.calls.map(([op])=>op).sort()).toEqual(["documents_list","sources_list"]);
 h.spy.mockRestore();
});

it("future P02 full-source seam uses the actual scoped catalogue pin as directory evidence, not fixed body or grant",async()=>{
 const h=await futureHostFixture(),read=vi.fn(()=>true);
 const scope={workspace_id:HOST_FIXTURE_SCOPE.workspaceId,restore_epoch:HOST_FIXTURE_SCOPE.restoreEpoch};
 bridge.call.mockReset().mockImplementation(async(op,p)=>op==="sources_list"?{sources:[source]}:op==="documents_list"?{documents:[doc],next_cursor:null,snapshot_count:1}:op==="ui_state_read"?scope:op==="personal_resources_query"?directoryFixture([source],p):Promise.reject(new Error(op)));
 render(h.wrap(<MaterialVisit><CanonicalLibrarySpace purpose="library" futureHostActive onReadSource={read}/></MaterialVisit>));
 await screen.findByRole("button",{name:/^打开原件 样板.txt/});
 fireEvent.click(within(screen.getByRole("group",{name:"内容筛选"})).getByRole("button",{name:"全部原件"}));
 const original=await screen.findByRole("button",{name:/^打开原件 样板.txt/});
 h.spy.mockClear();fireEvent.focus(original);
 const summary=document.querySelector("details.future-host-plans");
 expect(summary?.parentElement).toBe(screen.getByRole("region",{name:"全部原件"}));
 expect(original.compareDocumentPosition(summary!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
 const value=h.spy.mock.calls.at(-1)![1];
 expect(value).toMatchObject({page:"P02",anchor:"library.originalInspector",scope:HOST_FIXTURE_SCOPE,objectScope:HOST_FIXTURE_SCOPE,object:{kind:"source",id:source.source_id,version:{state:"not-read"},readFacts:{declaredRevision:source.source_revision}}});
 expect(h.spy.mock.results.at(-1)!.value).toMatchObject({authorized:false,renderSlot:false});
 expect(read).not.toHaveBeenCalled();expect(bridge.call.mock.calls.some(([op])=>op==="source_get"||op==="source_original")).toBe(false);
 h.spy.mockRestore();
});
