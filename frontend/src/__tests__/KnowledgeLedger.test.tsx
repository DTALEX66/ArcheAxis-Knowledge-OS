import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { Profiler } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { ApiError } from "../api/client";
import type { KnowledgeLedgerDto } from "../api/core";
import { ArchivedKnowledgeSpace as CanonicalKnowledgeSpace } from "./archive/ArchivedKnowledgeSpace";
import { SpaceView } from "../spaces/SpaceView";
import { LearningLibraryTabs } from "../spaces/LearningLibraryTabs";

const api = vi.hoisted(() => ({ coreCommand: vi.fn(), listKnowledgeLedger: vi.fn() }));
vi.mock("../api/core", () => api);
vi.mock("../components/KnowledgeCoursePanel", () => ({ KnowledgeCoursePanel: () => null }));

beforeEach(() => {
  api.coreCommand.mockReset();
  api.listKnowledgeLedger.mockReset();
});

function page(first: number, next_cursor: string | null, snapshot_count = 10000): KnowledgeLedgerDto {
  return {
    schema: "archeaxis.knowledge-ledger/v1", snapshot_count, next_cursor,
    items: Array.from({ length: 50 }, (_, offset) => {
      const version = first + offset;
      return {
        knowledge_id: `version-${version}`, head: `知识 ${version}`,
        created_at: "2026-11-30T00:00:00Z", status: "accepted",
        active: version !== 48, currentness: version === 48 ? "superseded" : "current",
        ...(version === 48 ? { superseded_by: "version-1" } : {}),
      };
    }),
  };
}

it("reads the chosen immutable knowledge and its successor without creating a course or losing a practice draft", async () => {
  api.listKnowledgeLedger.mockResolvedValue(page(48, null, 50));
  api.coreCommand.mockImplementation(async (op, {id}) => {
    if (op === "knowledge_get") return { knowledge_id:id, version:id, body:"正文 " + id, status:"accepted" };
    if (op === "knowledge_qualification") return {
      knowledge_id:id, status:"accepted", exists:true, currentness:id==="version-48"?"superseded":"current",
      active:id!=="version-48", superseded_by:id==="version-48"?"version-1":null, successor_count:id==="version-48"?1:0, valid_to:null,
    };
    throw new Error(op);
  });
  render(<LearningLibraryTabs active page="11"><textarea defaultValue="还未交卷"/></LearningLibraryTabs>);
  const draft = screen.getByRole("textbox");
  expect(api.listKnowledgeLedger).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("tab",{name:"知识"}));
  const row = await screen.findByRole("button",{name:"知识 48"});
  fireEvent.click(row);
  expect(await screen.findByText("正文 version-48")).toBeVisible();
  expect(screen.queryByText("正文 version-1")).toBeNull();
  fireEvent.click(await screen.findByRole("button",{name:"查看首个后继修订"}));
  expect(await screen.findByText("正文 version-1")).toBeVisible();
  fireEvent.keyDown(screen.getByText("正文 version-1"),{key:"Escape"});
  expect(await screen.findByText("正文 version-48")).toBeVisible();
  fireEvent.keyDown(screen.getByText("正文 version-48"),{key:"Escape"});
  expect(row).toHaveFocus();
  fireEvent.click(screen.getByRole("tab",{name:"练习与复盘"}));
  expect(draft).toBeVisible();
  expect(draft).toHaveValue("还未交卷");
  expect(api.coreCommand.mock.calls.every(([op])=>["knowledge_get","knowledge_qualification"].includes(op))).toBe(true);
});

it("reads saved notes, rejects mismatched document bytes, and queries backlinks only at the selected version", async () => {
  api.listKnowledgeLedger.mockResolvedValue({ ...page(1,null,0),items:[] });
  const note={ document_id:"note", version:3, content_sha256:"a".repeat(64), title:"保留的笔记" };
  let changed = true;
  api.coreCommand.mockImplementation(async op => {
    if(op==="documents_list")return {documents:[note],next_cursor:null,snapshot_count:1};
    if(op==="document_version")return {...note, content_sha256:changed?"b".repeat(64):note.content_sha256,
      blocks:[],text_projection:changed?"错误的笔记":"原版笔记"};
    if(op==="document_graph")return { schema:"archeaxis.relation-projection/v1",center:note,nodes:[],edges:[],
      unsupported_sources:[],scan:{scanned:5,complete:true} };
    throw new Error(op);
  });
  render(<LearningLibraryTabs active page="07"><span>课程目录</span></LearningLibraryTabs>);
  fireEvent.click(screen.getByRole("tab",{name:"知识"}));
  fireEvent.click(await screen.findByRole("button",{name:"浏览文档与笔记"}));
  fireEvent.click(await screen.findByRole("button",{name:/保留的笔记/}));
  expect(await screen.findByRole("alert")).toHaveTextContent(/引用暂时无法读取/);
  expect(screen.queryByText("错误的笔记")).toBeNull();
  changed=false;
  fireEvent.click(screen.getByRole("button",{name:"重试引用"}));
  expect(await screen.findByText("原版笔记")).toBeVisible();
  fireEvent.click(screen.getByRole("button",{name:"读取第 3 版反向链接"}));
  expect(await screen.findByText(/已显示 0 条反链/)).toBeVisible();
  expect(api.coreCommand.mock.calls).toEqual([
    ["documents_list",{}],["document_version",{document_id:"note",version:3}],
    ["document_version",{document_id:"note",version:3}],["document_graph",{document_id:"note",version:3}],
  ]);
});

it("updates the rendered window only at its anchor while preserving forward coverage", async () => {
  api.listKnowledgeLedger.mockResolvedValue(page(1, "next"));
  const commit = vi.fn();
  render(<Profiler id="knowledge" onRender={commit}><CanonicalKnowledgeSpace /></Profiler>);
  fireEvent.click(screen.getByRole("button", { name: "浏览知识账本" }));
  const viewport = await screen.findByRole("region", { name: "知识账本滚动区域" });
  const rows = within(viewport);
  commit.mockClear();

  viewport.scrollTop = 175;
  fireEvent.scroll(viewport);
  expect(commit).not.toHaveBeenCalled();
  // At one pixel before the anchor, the viewport still includes row 13.
  expect(rows.getByRole("button", { name: "知识 13" })).toBeInTheDocument();
  expect(rows.queryByRole("button", { name: "知识 14" })).not.toBeInTheDocument();

  viewport.scrollTop = 176;
  fireEvent.scroll(viewport);
  expect(commit).toHaveBeenCalledTimes(1);
  expect(rows.getByRole("button", { name: "知识 14" })).toBeInTheDocument();
  expect(api.listKnowledgeLedger).toHaveBeenCalledTimes(1);
});

it("loads one cursor at the visible tail, windows the rows and opens the exact superseded version", async () => {
  let sendPage!: (result: KnowledgeLedgerDto) => void;
  api.listKnowledgeLedger.mockResolvedValueOnce(page(1, "second"))
    .mockReturnValueOnce(new Promise<KnowledgeLedgerDto>(resolve => { sendPage = resolve; }));
  api.coreCommand.mockImplementation(async (operation: string) => {
    if (operation === "knowledge_get") return {
      knowledge_id: "version-48", title: "历史版本", body: "早期正文", version: "saved-48", status: "accepted",
    };
    if (operation === "knowledge_qualification") return {};
    if (operation === "search") return { items: [], transforms: [] };
    throw new Error(operation);
  });
  render(<CanonicalKnowledgeSpace showMachine={false} />);
  expect(api.listKnowledgeLedger).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "浏览知识账本" }));
  await screen.findByText("已读取 50 / 10000 个知识版本");
  const viewport = screen.getByRole("region", { name: "知识账本滚动区域" });
  expect(within(viewport).getAllByRole("listitem")).toHaveLength(13);
  expect(within(viewport).queryByRole("button", { name: "知识 48" })).not.toBeInTheDocument();
  Object.defineProperty(viewport, "clientHeight", { value: 360 });
  Object.defineProperty(viewport, "scrollHeight", { value: 2200 });
  viewport.scrollTop = 1840;
  fireEvent.scroll(viewport);
  fireEvent.scroll(viewport);
  expect(api.listKnowledgeLedger.mock.calls).toEqual([[undefined], ["second"]]);
  const previous = within(viewport).getByRole("button", { name: "知识 48" });
  expect(previous.closest("li")).toHaveTextContent("已接受 · 已被后继版本替代");
  await act(async () => sendPage(page(51, "third")));
  expect(viewport.scrollTop).toBe(1840);
  expect(screen.getByText("已读取 100 / 10000 个知识版本")).toBeVisible();
  expect(within(viewport).getAllByRole("listitem").length).toBeLessThan(20);
  expect(within(viewport).getByRole("button", { name: "知识 48" })).toBe(previous);

  fireEvent.click(previous);
  expect(await screen.findByRole("article", { name: "候选对照" })).toHaveAttribute("data-knowledge-id", "version-48");
  expect(api.coreCommand).toHaveBeenCalledWith("knowledge_get", { id: "version-48" });
  expect(api.coreCommand).not.toHaveBeenCalledWith("knowledge_get", { id: "version-1" });
  expect(viewport.scrollTop).toBe(1840);

  fireEvent.change(screen.getByRole("textbox", { name: "搜索内容" }), { target: { value: "测试" } });
  fireEvent.click(screen.getByRole("button", { name: "搜索" }));
  expect(api.coreCommand).toHaveBeenCalledWith("search", { q: "测试", active_only: false });
  expect(screen.queryByRole("region", { name: "知识账本滚动区域" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "浏览知识账本" }));
  expect(viewport.scrollTop).toBe(1840);
  expect(api.listKnowledgeLedger).toHaveBeenCalledTimes(2);
});

it("keeps loaded versions on a stale cursor and explicitly restarts from page one", async () => {
  api.listKnowledgeLedger.mockResolvedValueOnce(page(1, "stale"))
    .mockRejectedValueOnce(new ApiError(409, "cursor stale"))
    .mockResolvedValueOnce(page(201, null, 50));
  render(<CanonicalKnowledgeSpace />);
  fireEvent.click(screen.getByRole("button", { name: "浏览知识账本" }));
  fireEvent.click(await screen.findByRole("button", { name: "加载更多" }));
  expect(await screen.findByText(/续读位置已失效/)).toBeVisible();
  expect(screen.getByRole("button", { name: "知识 1" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "重新读取账本" }));
  expect(await screen.findByRole("button", { name: "知识 201" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "知识 1" })).not.toBeInTheDocument();
  expect(api.listKnowledgeLedger.mock.calls).toEqual([[undefined], ["stale"], [undefined]]);
});

it("reports an older Core's unavailable ledger and retains lexical search", async () => {
  api.listKnowledgeLedger.mockRejectedValueOnce(new ApiError(405, "unsupported", "incompatible"));
  api.coreCommand.mockResolvedValue({ items: [{ knowledge_id: "search-id", head: "命中", status: "candidate" }], transforms: [] });
  render(<CanonicalKnowledgeSpace />);
  fireEvent.click(screen.getByRole("button", { name: "浏览知识账本" }));
  expect(await screen.findByText(/当前本地核心暂不提供知识账本/)).toBeVisible();
  expect(screen.queryByText("知识账本尚无记录。")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "搜索" }));
  expect(await screen.findByRole("button", { name: "命中" })).toBeVisible();
});

it("opens the ledger directly from production page 02 without remounting the library", async () => {
  api.listKnowledgeLedger.mockResolvedValue(page(1, "next"));
  api.coreCommand.mockImplementation(async (operation: string) => {
    if (operation === "sources_list") return { sources: [] };
    if (operation === "documents_list") return { documents: [] };
    throw new Error(operation);
  });
  render(<SpaceView spaceId="library" uiPageId="02" onInspect={vi.fn()} onNavigate={vi.fn()} />);
  await screen.findByText(/暂无已保存文档/);
  const filter = screen.getByRole("searchbox", { name: "筛选已加载文档标题与来源" });
  fireEvent.change(filter, { target: { value: "保留筛选" } });
  expect(api.listKnowledgeLedger).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole("button", { name: "浏览知识账本" }));
  const viewport = await screen.findByRole("region", { name: "知识账本滚动区域" });
  expect(within(viewport).getByRole("button", { name: "知识 1" })).toBeVisible();
  expect(screen.getAllByRole("heading", { name: "资料与知识" })).toHaveLength(1);
  expect(screen.queryByRole("button", { name: "浏览知识账本" })).not.toBeInTheDocument();
  expect(screen.getByRole("searchbox", { name: "筛选已加载文档标题与来源" })).toBe(filter);
  expect(filter).toHaveValue("保留筛选");
  expect(screen.getByRole("button", { name: "导入原件" })).toBeEnabled();
  Object.defineProperty(viewport, "scrollHeight", { value: 2200 });
  Object.defineProperty(viewport, "clientHeight", { value: 360 });
  viewport.scrollTop = 460;
  fireEvent.scroll(viewport);
  expect(within(viewport).getByRole("button", { name: "知识 15" })).toBeVisible();

  fireEvent.click(screen.getByRole("button", { name: "关闭知识账本" }));
  expect(screen.queryByRole("region", { name: "知识账本滚动区域" })).not.toBeInTheDocument();
  viewport.scrollTop = 0;
  fireEvent.click(screen.getByRole("button", { name: "浏览知识账本" }));
  expect(screen.getByRole("region", { name: "知识账本滚动区域" })).toBe(viewport);
  expect(viewport.scrollTop).toBe(460);
  expect(api.listKnowledgeLedger).toHaveBeenCalledTimes(1);
});

it.each(["current","historical","changed","mismatched","retry"] as const)(
  "knowledge reading offers only a verified direct exercise: %s", async mode=>{
    const source={knowledge_id:"version-1",version:"fixed-hash",body:"独立学习资料",status:"accepted",source_id:"source-1",anchor_id:"anchor-1"};
    const current={knowledge_id:source.knowledge_id,exists:true,status:"accepted",currentness:"current",active:true,superseded_by:null,successor_count:0,valid_to:null};
    const historic={...current,currentness:"superseded",active:false,superseded_by:"version-2",successor_count:1};
    let qualificationReads=0,attempts=0;
    api.listKnowledgeLedger.mockResolvedValue(page(1,null,50));
    api.coreCommand.mockImplementation(async (op:string,body:Record<string,unknown>)=>{
      if(op==="knowledge_get")return source;
      if(op==="knowledge_qualification"){
        qualificationReads++;
        return mode==="historical"||mode==="changed"&&qualificationReads>1?historic:current;
      }
      if(op==="learning_reference")return {item_key:body.item_key,knowledge_id:source.knowledge_id};
      if(op==="assessment_create"){
        attempts++;
        if(mode==="retry"&&attempts===1)throw Error("readback interrupted");
        return {item_key:body.item_key,knowledge_id:source.knowledge_id,knowledge_version:source.knowledge_id,
          assessment_id:"fixed-assessment",question:"解释固定知识",source_id:mode==="mismatched"?"other":source.source_id,anchor_id:source.anchor_id};
      }
      throw Error(op);
    });
    const navigate=vi.fn();
    render(<LearningLibraryTabs active page="06" onPractice={navigate}><textarea aria-label="保留的编辑" defaultValue="未提交正文"/></LearningLibraryTabs>);
    fireEvent.click(screen.getByRole("tab",{name:"知识"}));
    fireEvent.click(await screen.findByRole("button",{name:"知识 1"}));
    expect(await screen.findByText(source.body)).toBeVisible();
    if(mode==="historical"){
      expect(await screen.findByText("历史知识版本，已有后续修订。")).toBeVisible();
      expect(screen.queryByRole("button",{name:"由此知识建立独立练习"})).toBeNull();
    }else{
      const action=await screen.findByRole("button",{name:"由此知识建立独立练习"});
      expect(api.coreCommand.mock.calls.some(([op])=>["learning_reference","assessment_create"].includes(op))).toBe(false);
      fireEvent.click(action);
      if(mode==="changed")expect(await screen.findByText("此知识的有效状态或固定版本已变化，请返回核对；未建立练习。")).toBeVisible();
      else if(mode==="mismatched")expect(await screen.findByText(/练习创建未完整核对/)).toBeVisible();
      else{
        if(mode==="retry"){
          expect(await screen.findByText(/练习创建未完整核对/)).toBeVisible();
          fireEvent.click(screen.getByRole("button",{name:"由此知识建立独立练习"}));
        }
        const open=await screen.findByRole("button",{name:"打开本次练习"});
        expect(navigate).not.toHaveBeenCalled();
        fireEvent.click(open);
        const writes=api.coreCommand.mock.calls.filter(([op])=>["learning_reference","assessment_create"].includes(op));
        expect(writes).toHaveLength(mode==="retry"?4:2);
        const key=writes[0][1].item_key;
        expect(writes.every(([,payload])=>payload.item_key===key&&payload.body.knowledge_id===source.knowledge_id)).toBe(true);
        expect(navigate).toHaveBeenCalledWith(key);
      }
    }
    if(mode==="historical"||mode==="changed")expect(api.coreCommand.mock.calls.some(([op])=>["learning_reference","assessment_create"].includes(op))).toBe(false);
    if(mode==="mismatched")expect(screen.queryByRole("button",{name:"打开本次练习"})).toBeNull();
    expect(api.coreCommand.mock.calls.some(([op])=>["course_from_knowledge","knowledge_review","learning_review","machine_answer","teaching_create"].includes(op))).toBe(false);
    fireEvent.click(screen.getByRole("tab",{name:"继续学习"}));
    expect(screen.getByRole("textbox",{name:"保留的编辑"})).toHaveValue("未提交正文");
  });
