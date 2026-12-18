import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ApiError } from "../api/client";
import { savePlace } from "../presentation/readingPlace";
import { OrbitReading } from "../spaces/OrbitReading";

const bridge = vi.hoisted(() => ({
  call: vi.fn(), server: {workspace_id: "pin-test", restore_epoch: "original"},
}));
vi.mock("../api/core", () => ({coreCommand: bridge.call}));
vi.mock("../presentation/useCoreWorkingState", () => ({useOptionalCoreWorkingState: () => bridge}));
const digest = "a".repeat(64);
const pin = {source_id: "src_first", source_revision: digest, sha256: digest};
const source = {...pin, original_name: "同名.txt", imported_at: "2026-01-01"};
const resume = {anchor_id:"a_old", position:JSON.stringify({type:"text", start:6, end:12, location_status:"located"})};
const proof = {...pin, ...resume, scope:"locator_provenance_only", current_source_revision:digest, status:"CURRENT"};
const recent = Array.from({length:500}, (_, i) => ({
  ...source, source_id:"src_"+i, sha256:"b".repeat(64), source_revision:"b".repeat(64),
}));
const onRead = vi.fn(() => true);
const view = () => <OrbitReading documents={[]} onNavigate={vi.fn()} onRead={onRead}/>;
const button = (name:string) => screen.queryByRole("button",{name});
const read = async (op:string) => {
  if (op==="sources_list") return {sources:recent};
  if (op==="source_get") return source;
  if (op==="anchor_resolve") return proof;
  throw Error(op);
};
beforeEach(() => {
  bridge.server.restore_epoch = "original";
  bridge.call.mockImplementation(read);
  savePlace(bridge.server, {...pin, resume});
});
afterEach(() => {
  cleanup();
  localStorage.removeItem('aaos.reading-place.v1.["pin-test","original"]');
  bridge.call.mockReset();
  onRead.mockClear();
});

it.each(["500 newer namesakes", "unavailable list"])("resumes by source and anchor identity with %s",async scenario => {
  if (scenario==="unavailable list") bridge.call.mockImplementation(async op => {
    if (op==="sources_list") throw Error("offline");
    return read(op);
  });
  render(view());
  fireEvent.click(await screen.findByRole("button",{name:"继续阅读"}));
  expect(bridge.call).toHaveBeenCalledWith("source_get", {source_id:pin.source_id});
  expect(bridge.call).toHaveBeenCalledWith("anchor_resolve", {source_id:pin.source_id,anchor_id:resume.anchor_id});
  expect(onRead).toHaveBeenCalledWith({...pin,resume});
  expect(button("导入第一份资料")).toBeNull();
});

it.each([
  ["wrong original", "source_get", {...source, source_id:"src_other"}],
  ["different bytes", "source_get", {...source, sha256:"b".repeat(64)}],
  ["different revision", "source_get", {...source, source_revision:"b".repeat(64)}],
  ["wrong anchor", "anchor_resolve", {...proof,anchor_id:"another"}],
  ["shifted position", "anchor_resolve", {...proof,position:resume.position.replace("12","15")}],
  ["stale extraction", "anchor_resolve", {...proof,status:"STALE"}],
  ["different live revision", "anchor_resolve", {...proof,current_source_revision:"b".repeat(64)}],
] as const)("refuses %s without replacing the saved pin",async (_,operation,wrong) => {
  const stored = localStorage.getItem('aaos.reading-place.v1.["pin-test","original"]');
  bridge.call.mockImplementation(async op => op===operation ? wrong : read(op));
  render(view());
  expect(await screen.findByRole("alert")).toHaveTextContent(/版本|引文/);
  expect(button("继续阅读")).toBeNull();
  expect(onRead).not.toHaveBeenCalled();
  expect(localStorage.getItem('aaos.reading-place.v1.["pin-test","original"]')).toBe(stored);
});

it.each([404,503])("separates unavailable metadata from a missing original (%i)",async code => {
  bridge.call.mockImplementation(async op => {
    if (op==="source_get") throw new ApiError(code,"source unavailable");
    return read(op);
  });
  render(view());
  const message = await screen.findByRole("alert");
  expect(message).toHaveTextContent(code===404 ? /找不到已保存的原件/ : /暂时无法核对/);
  expect(button("继续阅读")).toBeNull();
  expect(button("导入第一份资料")).toBeNull();
});

const documentPin={kind:"document" as const,document_id:"B",version:1,block_id:"段落:二",paragraph:2,content_sha256:digest};
const firstBlock={kind:"paragraph",block_id:"first",text_projection:"第一段"};
const targetBlock={kind:"paragraph",block_id:documentPin.block_id,text_projection:"第二段"};
const fixedDocument={document_id:"B",version:1,content_sha256:digest,title:"B 观测记录",blocks:[
  {kind:"heading",block_id:"heading",text_projection:"小节"},firstBlock,
  {kind:"paragraph",block_id:"blank",text_projection:"  "},targetBlock,
]};
const summary={document_id:"B",version:2,content_sha256:"c".repeat(64),title:"列表中的标题",source_id:null,source_revision:null};
const nextReading=()=>within(screen.getByRole("region",{name:"接续阅读"}));
const versionCalls=()=>bridge.call.mock.calls.filter(([op])=>op==="document_version");

it.each(["newer summary","absent from 500 summaries","conflicting cached title"])("binds the title to the checked document with %s",async scenario=>{
  const docs=scenario==="newer summary" ? [summary] : scenario==="conflicting cached title" ?
    [{...summary,version:1,content_sha256:digest}] : Array.from({length:500},(_,i)=>({...summary,document_id:"other"+i}));
  savePlace(bridge.server,documentPin);
  bridge.call.mockImplementation(async op=>op==="document_version" ? fixedDocument : read(op));
  const open=vi.fn(), latest=vi.fn();
  render(<OrbitReading documents={docs} onNavigate={vi.fn()} onRead={onRead} onReference={open} onOpenDocument={latest}/>);
  const next=nextReading();
  expect(await next.findByRole("heading",{name:fixedDocument.title})).toBeVisible();
  expect(next.getByText("固定文档 V1 · 第 2 段")).toBeVisible();
  expect(versionCalls()).toEqual([["document_version",{document_id:"B",version:1}]]);
  fireEvent.click(next.getByRole("button",{name:"继续阅读"}));
  expect(open).toHaveBeenCalledWith({kind:"document",document_id:"B",version:1,block_id:documentPin.block_id},digest);
  expect(latest).not.toHaveBeenCalled();
  expect(onRead).not.toHaveBeenCalled();
});

it.each([
  ["another ID",{document_id:"A"}], ["new revision",{version:2}], ["wrong bytes",{content_sha256:"b".repeat(64)}],
  ["missing block",{blocks:[firstBlock]}], ["shifted paragraph",{blocks:[targetBlock,firstBlock]}],
  ["heading instead of paragraph",{blocks:[firstBlock,{...targetBlock,kind:"heading"}]}],
  ["empty paragraph",{blocks:[firstBlock,{...targetBlock,text_projection:"  "}]}],
  ["ambiguous block",{blocks:[firstBlock,targetBlock,targetBlock]}],
] as const)("withholds the document title and action for %s without replacing the pin",async (_,change)=>{
  savePlace(bridge.server,documentPin);
  const key='aaos.reading-place.v1.["pin-test","original"]', stored=localStorage.getItem(key);
  bridge.call.mockImplementation(async op=>op==="document_version" ? {...fixedDocument,...change} : read(op));
  const open=vi.fn(), latest=vi.fn();
  render(<OrbitReading documents={[summary]} onNavigate={vi.fn()} onRead={onRead} onReference={open} onOpenDocument={latest}/>);
  const next=nextReading();
  expect(await next.findByRole("alert")).toHaveTextContent(/版本不符|对应段落/);
  expect(next.queryByRole("button",{name:"继续阅读"})).toBeNull();
  expect(next.queryByText(/观测记录|列表中的标题/)).toBeNull();
  expect(bridge.call.mock.calls.map(([op])=>op).sort()).toEqual(["document_version","sources_list"]);
  expect(localStorage.getItem(key)).toBe(stored);
  expect(open).not.toHaveBeenCalled();
  expect(latest).not.toHaveBeenCalled();
});

it.each([404,503])("does not borrow the latest title after a pinned document read fails (%i)",async code=>{
  savePlace(bridge.server,documentPin);
  bridge.call.mockImplementation(async op=>{
    if(op!=="document_version")return read(op);
    if(versionCalls().length===1)throw new ApiError(code,"unavailable");
    return fixedDocument;
  });
  render(<OrbitReading documents={[summary]} onNavigate={vi.fn()} onRead={onRead}/>);
  const next=nextReading();
  expect(await next.findByRole("alert")).toHaveTextContent(code===404 ? /找不到已保存的文档版本/ : /暂时无法核对文档版本/);
  expect(next.queryByText(summary.title)).toBeNull();
  expect(button("继续阅读")).toBeNull();
  expect(versionCalls()).toHaveLength(1);
  if(code===404)expect(button("重新核对")).toBeNull();
  else {
    fireEvent.click(next.getByRole("button",{name:"重新核对"}));
    expect(await next.findByRole("heading",{name:fixedDocument.title})).toBeVisible();
    expect(versionCalls()).toHaveLength(2);
  }
});

it("keeps a page pin independent of recent sources without inventing an anchor",async () => {
  savePlace(bridge.server,{...pin,pdfPage:2});
  bridge.call.mockImplementation(async op => op==="source_get" ? {...source,original_name:"p.pdf"} : read(op));
  render(view());
  fireEvent.click(await screen.findByRole("button",{name:"继续阅读"}));
  expect(onRead).toHaveBeenCalledWith({...pin,pdfPage:2});
  expect(bridge.call.mock.calls.some(([op]) => op==="anchor_resolve")).toBe(false);
});

it("discards a late read across a restore and never suggests first import during validation",async () => {
  let finish!:(value:unknown)=>void;
  bridge.call.mockImplementation(async op => op==="source_get" ? new Promise(resolve=>{finish=resolve;}) : {sources:[]});
  const mounted=render(view());
  await waitFor(()=>expect(finish).toBeDefined());
  expect(button("导入第一份资料")).toBeNull();
  expect(button("打开资料库")).toBeNull();
  bridge.server.restore_epoch = "restored";
  mounted.rerender(view());
  expect(await screen.findByRole("button",{name:"导入第一份资料"})).toBeVisible();
  await act(async()=>finish(source));
  expect(button("继续阅读")).toBeNull();
  expect(screen.queryByRole("alert")).toBeNull();
});

it.each(["documents_list","learning_items"])("does not block an exact saved anchor when %s fails in the parent", async failed => {
  const {CanonicalWorkspaceSpace}=await import("../spaces/CanonicalWorkspaceSpace");
  bridge.call.mockImplementation(async op => {
    if (op===failed) throw new ApiError(503,"offline","unavailable");
    if (op==="learning_items") return {items:[]};
    if (op==="documents_list") return {documents:[]};
    return read(op);
  });
  render(<CanonicalWorkspaceSpace onReadSource={onRead} onNavigate={vi.fn()}/>);
  fireEvent.click(await screen.findByRole("button",{name:"继续阅读"}));
  expect(onRead).toHaveBeenCalledWith({...pin,resume});
  expect(button("导入第一份资料")).toBeNull();
  expect(screen.getByRole("alert")).toHaveTextContent("读取失败");
  expect(screen.getByRole("button",{name:/查看诊断/})).toBeEnabled();
});

it("does not advertise a first import while document presence is unknown",async()=>{
  localStorage.removeItem('aaos.reading-place.v1.["pin-test","original"]');
  bridge.call.mockResolvedValue({sources:[]});
  const tree=(ready:boolean)=><OrbitReading documentsReady={ready} documents={[]} onRead={onRead} onNavigate={vi.fn()}/>;
  const ui=render(tree(false));
  await screen.findByText("资料列表待确认");
  expect(button("导入第一份资料")).toBeNull();
  ui.rerender(tree(true));
  expect(await screen.findByRole("button",{name:"导入第一份资料"})).toBeEnabled();
});
