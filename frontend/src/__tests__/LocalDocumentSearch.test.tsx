import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { LocalDocumentSearch } from "../components/LocalDocumentSearch";
import { CanonicalWorkspaceSpace } from "../spaces/CanonicalWorkspaceSpace";
import { reviewDeadline, workspaceReviews } from "../presentation/workspaceReview";
const bridge=vi.hoisted(()=>({call:vi.fn()}));
vi.mock("../api/core",()=>({coreCommand:bridge.call}));
afterEach(()=>{cleanup();bridge.call.mockReset();});
const row={document_id:"doc_real",title:"本地文档",version:3,content_sha256:"a".repeat(64),head:"真实正文",source_id:null};
function response(documents=[row]) {return {items:[],transforms:[],count:0,transform_count:0,documents,document_count:documents.length};}
function submit(value:string) {fireEvent.change(screen.getByRole("searchbox"),{target:{value}});fireEvent.click(screen.getByRole("button",{name:"搜索文档"}));}
it("SIMULATED: searches the local Core and opens its stable document ID with no AI operation",async()=>{
  bridge.call.mockResolvedValue(response());const open=vi.fn();render(<LocalDocumentSearch onOpenDocument={open}/>);submit("本地");
  fireEvent.click(await screen.findByRole("button",{name:"本地文档 · 第 3 版"}));
  expect(open).toHaveBeenCalledWith("doc_real");expect(bridge.call.mock.calls).toEqual([["search",{q:"本地",active_only:false}]]);
  expect(screen.getByText("真实正文")).toBeInTheDocument();
});
it("opens the searched version and fingerprint while recent documents still open for editing", async () => {
  bridge.call.mockImplementation(async (operation: string) => {
    if (operation === "documents_list") return { documents: [row] };
    if (operation === "learning_items") return { items: [] };
    if (operation === "search") return response();
    throw new Error(operation);
  });
  const openLatest = vi.fn(), openReference = vi.fn();
  render(<CanonicalWorkspaceSpace onNavigate={vi.fn()} onOpenDocument={openLatest} onOpenReference={openReference}/>);
  fireEvent.click(screen.getByRole("button", { name: "查找文档" }));
  submit("本地");
  const results = await screen.findByRole("list", { name: "本地文档搜索结果" });
  fireEvent.click(await within(results).findByRole("button", { name: "本地文档 · 第 3 版" }));
  expect(openReference).toHaveBeenCalledWith({ kind: "document", document_id: "doc_real", version: 3 }, row.content_sha256);
  expect(openLatest).not.toHaveBeenCalled();
  fireEvent.click(within(screen.getByLabelText("继续阅读与编辑")).getByRole("button", { name: "本地文档 独立文档 第 3 版" }));
  expect(openLatest).toHaveBeenCalledWith("doc_real");
});
it("does not show a failed local search as zero matches",async()=>{
  bridge.call.mockRejectedValue(new Error("offline"));render(<LocalDocumentSearch/>);submit("内容");
  await screen.findByRole("alert");expect(screen.queryByText(/0 个文档结果/)).toBeNull();
});
it.each([response([row,row]),{...response(),document_count:2},{...response(),documents:undefined},response([{...row,content_sha256:"bad"}])])("refuses mismatched or ambiguous result identity",async result=>{
  bridge.call.mockResolvedValue(result);render(<LocalDocumentSearch/>);submit("文档");await screen.findByRole("alert");
  expect(screen.queryByRole("button",{name:"本地文档 · v3"})).toBeNull();
});
it("suppresses an old response after a newer query or clearing the input",async()=>{
  let finish!:(value:unknown)=>void;bridge.call.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;})).mockResolvedValueOnce(response([]));
  render(<LocalDocumentSearch/>);submit("旧");submit("新");await screen.findByText(/“新” · 0/);
  finish(response());await waitFor(()=>expect(screen.queryByRole("button",{name:"本地文档 · v3"})).toBeNull());
  expect(screen.getByText(/“新” · 0/)).toBeInTheDocument();fireEvent.change(screen.getByRole("searchbox"),{target:{value:""}});
  expect(screen.queryByText(/个文档结果/)).toBeNull();
});
it("does not submit during composition and uses UTF-8 bytes for the Core query bound",async()=>{
  bridge.call.mockResolvedValue(response([]));render(<LocalDocumentSearch/>);const input=screen.getByRole("searchbox");
  fireEvent.change(input,{target:{value:"拼音"}});fireEvent.compositionStart(input);fireEvent.submit(input.closest("form")!);
  expect(bridge.call).not.toHaveBeenCalled();fireEvent.compositionEnd(input);fireEvent.submit(input.closest("form")!);
  await screen.findByText(/“拼音” · 0/);submit("中".repeat(171));await screen.findByRole("alert");expect(bridge.call).toHaveBeenCalledTimes(1);
});
it("orders only verified due deadlines and treats SQLite timestamps as UTC",()=>{
  expect(reviewDeadline("2026-10-10 00:00:00")).toBe(Date.parse("2026-10-10T00:00:00Z"));
  expect(reviewDeadline("2026-10-10T08:00:00.123456+08:00")).toBe(Date.parse("2026-10-10T00:00:00.123Z"));
  expect(reviewDeadline("2026-10-10T00:00:00.999999+00:00")).toBe(Date.parse("2026-10-10T00:00:00.999Z"));
  expect(reviewDeadline("2026-02-30T08:00:00.1+08:00")).toBeNull();
  expect(reviewDeadline("2026-10-10T00:00:00+24:00")).toBeNull();
  expect(reviewDeadline("2026-02-30 00:00:00")).toBeNull();expect(reviewDeadline("tomorrow")).toBeNull();
  expect(workspaceReviews([{item_key:"later",next_review:"2026-10-10 01:00:00"},{item_key:"first",next_review:"2026-10-09 00:00:00"},{item_key:"future",next_review:"2099-01-01T00:00:00Z"},{item_key:"none",next_review:null},{item_key:"bad",next_review:"yesterday"}],Date.parse("2026-10-10T02:00:00Z"))).toEqual({due:[{item_key:"first",next_review:"2026-10-09 00:00:00"},{item_key:"later",next_review:"2026-10-10 01:00:00"}],unscheduled:1,unverified:1});
});

it("uses one persistent home field for retry, pinned results and clear, separate from import",async()=>{
  const open=vi.fn(),latest=vi.fn(),intake=vi.fn();
  bridge.call.mockRejectedValueOnce(new Error("PRIVATE_DETAIL")).mockResolvedValueOnce(response());
  render(<LocalDocumentSearch onImport={intake} onOpenResult={open} onOpenDocument={latest}/>);
  const field=screen.getByRole("searchbox");
  fireEvent.change(field,{target:{value:"本地"}});
  fireEvent.click(screen.getByRole("button",{name:"导入资料"}));
  expect(intake).toHaveBeenCalledOnce();
  expect(bridge.call).not.toHaveBeenCalled();
  fireEvent.submit(screen.getByRole("search"));
  expect(await screen.findByRole("alert")).toHaveTextContent("本地搜索暂不可用");
  expect(screen.queryByText(/PRIVATE_DETAIL/)).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:"重试"}));
  fireEvent.click(await screen.findByRole("button",{name:"本地文档 · 第 3 版"}));
  expect(open).toHaveBeenCalledWith(row);
  expect(latest).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"清除搜索"}));
  expect(screen.getByRole("searchbox")).toBe(field);
  expect(field).toHaveFocus();
  expect(screen.queryByRole("list")).toBeNull();
});

it("highlights a literal match only inside the returned excerpt and keeps the query editable on a miss",async()=>{
  bridge.call.mockResolvedValueOnce(response([{...row,head:"取样 [a*] 观测"}])).mockResolvedValueOnce(response([]));
  render(<LocalDocumentSearch onImport={vi.fn()} onOpenResult={vi.fn()}/>);
  submit("[a*]");
  expect(await screen.findByText("[a*]",{selector:"mark"})).toBeVisible();
  expect(screen.queryByRole("button",{name:/展开摘要/})).toBeNull();
  submit("缺少");
  expect(await screen.findByText(/试试文档标题或正文中的其他词/)).toBeVisible();
  expect(screen.getByRole("searchbox")).toHaveValue("缺少");
});

it("keeps all real results reachable from the single search and returns focus on Escape",async()=>{
  const rows=Array.from({length:20},(_,index)=>({...row,document_id:"doc_"+index,title:"研究资料 "+index,version:index+1}));
  bridge.call.mockResolvedValue(response(rows));
  const open=vi.fn(),intake=vi.fn();
  render(<LocalDocumentSearch onImport={intake} onOpenResult={open}/>);
  const input=screen.getByRole("searchbox");
  fireEvent.change(input,{target:{value:"研究"}});
  fireEvent.submit(screen.getByRole("search"));
  const region=await screen.findByRole("region",{name:"本地搜索结果"});
  const list=within(region).getByRole("list",{name:"本地文档搜索结果"});
  expect(list).toHaveAttribute("tabindex","0");
  expect(input).toHaveAttribute("aria-controls",region.id);
  expect(within(list).getAllByRole("listitem")).toHaveLength(20);
  const last=within(list).getByRole("button",{name:"研究资料 19 · 第 20 版"});
  input.focus();
  fireEvent.compositionStart(input);
  fireEvent.keyDown(input,{key:"ArrowDown"});
  expect(input).toHaveFocus();
  fireEvent.compositionEnd(input);
  fireEvent.keyDown(input,{key:"ArrowDown"});
  const first=within(list).getByRole("button",{name:"研究资料 0 · 第 1 版"});
  expect(first).toHaveFocus();
  fireEvent.keyDown(first,{key:"ArrowUp"});expect(input).toHaveFocus();
  fireEvent.keyDown(input,{key:"ArrowUp"});expect(last).toHaveFocus();
  fireEvent.click(last);expect(open).toHaveBeenCalledWith(rows[19]);
  fireEvent.keyDown(last,{key:"Escape"});
  expect(screen.queryByRole("region",{name:"本地搜索结果"})).toBeNull();
  expect(input).toHaveFocus();expect(input).toHaveValue("");expect(intake).not.toHaveBeenCalled();
});
