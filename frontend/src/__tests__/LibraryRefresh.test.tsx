import {useLayoutEffect,useState,type ReactNode} from "react";
import {CoreReadingPlaceProvider,useCoreReadingPlace} from "../presentation/useCoreReadingPlace";
import {ApiError} from "../api/client";
import type {ReadingSnapshot,ReadingWrite} from "../presentation/coreReadingPlace";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createHash, webcrypto } from "node:crypto";
import { simulateCitationLayout } from "../test/citationLayout";
import { CoreWorkingStateSession } from "../presentation/coreWorkingState";
import { CoreWorkingStateProvider } from "../presentation/useCoreWorkingState";
import { DockWorkspace } from "../workspace/DockWorkspace";
import { CanonicalLibrarySpace } from "../spaces/CanonicalLibrarySpace";
import { ArchivedLibrarySpace } from "./archive/ArchivedLibrarySpace";
const bridge=vi.hoisted(()=>({call:vi.fn()}));
vi.mock("../api/core",()=>({coreCommand:bridge.call}));
vi.mock("../spaces/CanonicalWorkspaceSpace",()=>({CanonicalWorkspaceSpace:()=> <p>SIMULATED 工作台</p>}));
vi.mock("../templates/TemplateWorkspace",()=>({TemplateLauncher:()=>null}));
vi.mock("../components/FolderIngest",()=>({FolderIngest:()=>null}));
class ResizeObserverStub {observe(){} unobserve(){} disconnect(){}}
const hash=createHash("sha256").update("原始导入内容").digest("hex");
const source={source_id:"imported-source",source_revision:hash,sha256:hash,original_name:"WebDriver证据.txt",imported_at:"2026-10-15"};
const documentRow=(id:string)=>({document_id:id,source_id:null,source_revision:null,title:id,version:1,content_sha256:hash});
let imported=false;
beforeEach(()=>{
  vi.stubGlobal("ResizeObserver",ResizeObserverStub);vi.stubGlobal("crypto",webcrypto);bridge.call.mockReset();imported=false;
  bridge.call.mockImplementation(async(op:string)=>{
    if(op==="sources_list")return {sources:imported?[source]:[]};
    if(op==="documents_list")return {documents:[],next_cursor:null,snapshot_count:0};
    if(op==="source_original")return {source_id:source.source_id,name:source.original_name,media_type:"text/plain",sha256:hash,content_base64:Buffer.from("原始导入内容").toString("base64")};
    if(op==="anchors_list")return {anchors:[]};
    if(op==="jobs_list")return {jobs:[]};
    throw new Error(op);
  });
});
afterEach(()=>vi.unstubAllGlobals());
const dockProps={spaceId:"library" as const,onInspect:vi.fn(),onNavigate:vi.fn()};
const resume={anchor_id:"anchor_501",position:JSON.stringify({type:"text",start:6,end:12,location_status:"located"})};
const fixedTarget={source_id:source.source_id,source_revision:hash,sha256:hash,resume};
it("does not retry a failed direct read on a background refresh or substitute the recent copy",async()=>{
  imported=true;
  const served=bridge.call.getMockImplementation()!;
  let missing=true;
  bridge.call.mockImplementation(async(op,payload)=>{
    if(op==="source_get"){
      if(missing)throw new Error("offline");
      return source;
    }
    if(op==="anchor_resolve")return {...source,...resume,position:"{}",status:"CURRENT",scope:"locator_provenance_only",current_source_revision:hash};
    return served(op,payload);
  });
  render(<CanonicalLibrarySpace purpose="reader" initialSourceTarget={fixedTarget}/>);
  await screen.findByText(/暂时无法核对原件/);
  missing=false;
  act(()=>window.dispatchEvent(new Event("archeaxis-job-changed")));
  const refresh=screen.getByRole("button",{name:"刷新资料列表"});
  await waitFor(()=>expect(refresh).toBeEnabled());
  expect(bridge.call.mock.calls.filter(([op])=>op==="source_get")).toHaveLength(1);
  expect(bridge.call.mock.calls.some(([op])=>op==="source_original")).toBe(false);
  fireEvent.click(refresh);
  await screen.findByText(/找不到该版本的已保存引文/);
  expect(bridge.call.mock.calls.filter(([op])=>op==="source_get")).toHaveLength(2);
  expect(screen.queryByLabelText("并排原件正文")).toBeNull();
});
it.each([false,true])("focuses a loaded original only if no later control has focus (%s)",async userMoved=>{
  imported=true;
  const rects=vi.spyOn(HTMLElement.prototype,"getClientRects").mockImplementation(()=>{
    const list=[new DOMRect(0,0,100,24)];
    return Object.assign(list,{item:(i:number)=>list[i]??null});
  });
  try {
    render(<><button>其它操作</button><CanonicalLibrarySpace purpose="reader" initialSourceTarget={source}/></>);
    const other=screen.getByRole("button",{name:"其它操作"});
    if(userMoved)other.focus();
    const heading=await screen.findByRole("heading",{name:"来源 "+source.original_name});
    await act(async()=>{await new Promise(requestAnimationFrame);});
    expect(userMoved?other:heading).toHaveFocus();
    expect(screen.getByText("原件一致 · 草稿独立")).toBeVisible();
    const receipt=screen.getByText("原件与导入时一致。草稿与原件分开保存。");
    expect(receipt).not.toBeVisible();
    fireEvent.click(screen.getByText("原件一致 · 草稿独立"));
    expect(receipt).toBeVisible();
    expect(screen.queryByText("内容待核对")).toBeNull();
    const review=screen.getByRole("button",{name:"标记本次内容已核对"});
    expect(review).toBeVisible();
    expect(review).toHaveAttribute("aria-pressed","false");
    fireEvent.click(review);
    expect(screen.getByText("内容已核对")).toBeVisible();
    expect(review).toHaveAttribute("aria-pressed","true");
    fireEvent.click(screen.getByRole("button",{name:"取消本次内容核对"}));
    expect(review).toHaveAttribute("aria-pressed","false");
    expect(screen.queryByText("内容待核对")).toBeNull();
    expect(screen.getByRole("region",{name:"阅读补充工具"})).toHaveAttribute("data-glass-surface","pane");
    expect(bridge.call.mock.calls.some(([op])=>op==="material_review_record")).toBe(false);
  } finally {rects.mockRestore();}
});

it.each(["same name in lists", "linked draft"])("opens only verified original bytes after locator failure (%s)",async variant=>{
  const served=bridge.call.getMockImplementation()!;
  const namesake={...source,source_id:"other-source"};
  bridge.call.mockImplementation(async(op,payload)=>{
    if(op==="sources_list")return {sources:variant==="linked draft"?[source]:[namesake]};
    if(op==="documents_list")return {documents:[{...documentRow("linked-draft"),
      source_id:source.source_id,source_revision:source.source_revision}],next_cursor:null,snapshot_count:1};
    if(op==="source_get")return source;
    return served(op,payload);
  });
  const {resume:obsoleteLocator,...pin}=fixedTarget;
  // Intentionally include an obsolete locator: original-only must not use it.
  render(<CanonicalLibrarySpace purpose="reader" initialSourceTarget={{...pin,
    originalOnly:true,resume:obsoleteLocator}}/>);
  expect(await screen.findByLabelText("并排原件正文")).toHaveTextContent("原始导入内容");
  expect(await screen.findByText("已打开指定版本的原件，未跳转到上次位置。")).toBeVisible();
  expect(screen.queryByText(/^已定位/)).toBeNull();
  expect(bridge.call).toHaveBeenCalledWith("source_get",{source_id:source.source_id});
  expect(bridge.call).toHaveBeenCalledWith("source_original",{source_id:source.source_id});
  expect(bridge.call.mock.calls.some(([op])=>op==="anchor_resolve"||op==="document_get")).toBe(false);
});
it("reads both pinned identities outside their lists and refuses to report an invisible range as located",async()=>{
  const served=bridge.call.getMockImplementation()!;
  bridge.call.mockImplementation(async(op,payload)=>{
    if(op==="source_get")return source;
    if(op==="anchor_resolve")return {...source,...resume,status:"CURRENT",scope:"locator_provenance_only",current_source_revision:hash};
    return served(op,payload);
  });
  const rectangles=Range.prototype.getClientRects;
  try {
    Range.prototype.getClientRects=()=>[] as unknown as DOMRectList;
    render(<CanonicalLibrarySpace purpose="reader" initialSourceTarget={fixedTarget}/>);
    expect(await screen.findByLabelText("并排原件正文")).toHaveTextContent("原始导入内容");
    await screen.findByText(/未能显示指定位置/);
    expect(screen.queryByText("已定位原文。")).toBeNull();
    expect(bridge.call).toHaveBeenCalledWith("source_get",{source_id:source.source_id});
    expect(bridge.call).toHaveBeenCalledWith("anchor_resolve",{source_id:source.source_id,anchor_id:resume.anchor_id});
    expect(window.getSelection()?.toString()).toBe("导入");
  } finally {Range.prototype.getClientRects=rectangles;}
});
it.each(["zero-width","zero-height","obscured","multiline"] as const)(
  "only offers to save the exact displayed range (simulated layout: %s)",async layout=>{
    const quote=layout==="zero-width"?"\u200b":"中文e\u0301\n下一行", text="甲"+quote+"乙";
    const digest=createHash("sha256").update(text).digest("hex");
    const row={...source,sha256:digest,source_revision:digest};
    const position=JSON.stringify({type:"text",start:3,end:3+Buffer.byteLength(quote),location_status:"located",
      checksum:createHash("sha256").update(quote).digest("hex")});
    const pin={source_id:row.source_id,source_revision:digest,sha256:digest,resume:{anchor_id:"quote",position}};
    const scoped={workspace_id:"a".repeat(32),restore_epoch:"initial"};
    function ReadingScope({children}:{children:ReactNode}){
      const reading=useCoreReadingPlace()?.session;
      useLayoutEffect(()=>{reading?.setScope(scoped);},[reading]);
      return children;
    }
    const serve=bridge.call.getMockImplementation()!;
    bridge.call.mockImplementation(async(op,payload)=>{
      if(op==="reading_place_read")return {...scoped,revision:0,status:"no_place",place:null,locator:null,saved_at:null};
      if(op==="source_get")return row;
      if(op==="source_original")return {source_id:row.source_id,name:row.original_name,media_type:"text/plain",sha256:digest,
        content_base64:Buffer.from(text).toString("base64")};
      if(op==="anchor_resolve")return {...row,...pin.resume,status:"CURRENT",scope:"locator_provenance_only",current_source_revision:digest};
      return serve(op,payload);
    });
    // The reader enables the saved-position control only in the native host.
    vi.stubGlobal("__TAURI__", {core: {invoke: vi.fn()}});
    const session=new CoreWorkingStateSession({read:async()=>({schema:"archeaxis.ui-working-state/v1" as const,
      workspace_id:"a".repeat(32),restore_epoch:"initial",state_revision:0,
      state:{drafts:{},opened_documents:[],active_document:null,page_id:"03",pending_original:null},
      draft_digests:{},pending_document_id:null,recovery_candidates:null,recovery_requires_confirmation:false}),
      write:vi.fn(),clearSaved:vi.fn(),recover:vi.fn()});
    await session.load();
    simulateCitationLayout('pre[aria-label="并排原件正文"]',quote,layout);
    render(<CoreWorkingStateProvider session={session}><CoreReadingPlaceProvider><ReadingScope><CanonicalLibrarySpace purpose="reader" initialSourceTarget={pin}/></ReadingScope></CoreReadingPlaceProvider></CoreWorkingStateProvider>);
    expect((await screen.findByLabelText("并排原件正文")).textContent).toBe(text);
    if(layout==="multiline"){
      expect(await screen.findByText("已定位原文。")).toHaveAttribute("role","status");
      expect(screen.getByRole("button",{name:"保存阅读位置"})).toBeEnabled();
    }else{
      expect(await screen.findByText(/未能显示指定位置/)).toHaveAttribute("role","alert");
      expect(screen.queryByText("已定位原文。")).toBeNull();
      expect(screen.queryByRole("button",{name:"保存阅读位置"})).toBeNull();
    }
    expect(window.getSelection()?.toString()).toBe(quote);
    expect(bridge.call.mock.calls.filter(([op])=>op==="anchor_resolve")).toHaveLength(1);
  });
it.each(["same","other","locator","offline","conflict","rejected"] as const)(
  "reconciles a reading receipt without rewriting or keeping the old warning (%s)",async outcome=>{
    const scope={workspace_id:"c".repeat(32),restore_epoch:"initial"};
    const quote="导入";
    const locator={type:"text",start:6,end:12,checksum:createHash("sha256").update(quote).digest("hex")};
    const target={...fixedTarget,resume:{...resume,position:JSON.stringify({...locator,location_status:"located"})}};
    let saved:ReadingSnapshot|undefined;
    const serve=bridge.call.getMockImplementation()!;
    bridge.call.mockImplementation(async(op,p)=>{
      if(op==="reading_place_read"){
        if(saved && outcome==="offline")throw new Error("unavailable");
        return saved??{...scope,revision:0,status:"no_place",place:null,locator:null,saved_at:null};
      }
      if(op==="reading_place_write"){
        if(outcome==="rejected")throw new ApiError(422,"invalid anchor");
        saved={...scope,revision:1,status:"resumable",saved_at:"2026-12-19T10:00:00Z",
          place:outcome==="other"||outcome==="conflict"?{...p.body.place,anchor_id:"another"}:p.body.place,
          locator:outcome==="locator"?{...locator,start:0,end:6}:locator};
        if(outcome==="conflict")throw new ApiError(409,"newer position");
        throw new Error("response lost");
      }
      if(op==="source_get")return source;
      if(op==="anchor_resolve")return {...source,...target.resume,status:"CURRENT",scope:"locator_provenance_only",current_source_revision:hash};
      return serve(op,p);
    });
    function ScopedReader(){
      const session=useCoreReadingPlace()!.session;
      useLayoutEffect(()=>{session.setScope(scope);},[session]);
      return <CanonicalLibrarySpace purpose="reader" initialSourceTarget={target}/>;
    }
    simulateCitationLayout('pre[aria-label="并排原件正文"]',quote,"rendered");
    render(<CoreReadingPlaceProvider><ScopedReader/></CoreReadingPlaceProvider>);
    const save=await screen.findByRole("button",{name:"保存阅读位置"});
    await waitFor(()=>expect(save).toBeEnabled());
    fireEvent.click(save);
    if(outcome==="conflict"||outcome==="rejected"){
      if(outcome==="conflict"){
        const again=await screen.findByRole("button",{name:"重新选择这里"});
        expect(screen.getByRole("alert")).toHaveTextContent("阅读位置已变更");
        expect(save).toBeDisabled();
        fireEvent.click(again);
        expect(screen.queryByText(/阅读位置已变更/)).toBeNull();
      }else{
        expect(await screen.findByRole("alert")).toHaveTextContent("之前的阅读位置保留");
      }
      expect(save).toBeEnabled();
      expect(bridge.call.mock.calls.filter(([op])=>op==="reading_place_read")).toHaveLength(outcome==="conflict"?2:1);
      expect(bridge.call.mock.calls.filter(([op])=>op==="reading_place_write")).toHaveLength(1);
      return;
    }
    await screen.findByText(/保存结果尚未核对/);
    expect(save).toBeDisabled();
    const check=screen.getByRole("button",{name:"重新核对阅读位置"});
    check.focus();
    fireEvent.click(check);
    await waitFor(()=>expect(bridge.call.mock.calls.filter(([op])=>op==="reading_place_read")).toHaveLength(2));
    expect(screen.queryByText(/保存结果尚未核对/)).toBeNull();
    const note=await screen.findByText(outcome==="same"?"已核对，工作台可从这里继续。":
      outcome==="offline"?"暂时无法核对阅读位置，请稍后再试。":"当前续读位置与这里不一致，未再次保存。");
    expect(note).toBeVisible();
    if(outcome==="offline"){
      expect(save).toBeDisabled();
      expect(screen.getByRole("button",{name:"重新核对阅读位置"})).toBeEnabled();
    }else{
      expect(save).toBeEnabled();
      expect(note).toHaveFocus();
    }
    expect(screen.queryByText(/已保存阅读位置/)).toBeNull();
    expect(bridge.call.mock.calls.filter(([op])=>op==="reading_place_write")).toHaveLength(1);
  });
it("locates a newly created standalone Markdown raw anchor without accepting other, old, or transform anchors or silently saving",async()=>{
  const text="前缀\n\n重复证据\n\n中间\n\n重复证据\n\n结尾",quote="重复证据";
  const second=text.lastIndexOf(quote),start=Buffer.byteLength(text.slice(0,second)),length=Buffer.byteLength(quote);
  const digest=createHash("sha256").update(text).digest("hex");
  const row={...source,original_name:"定位资料.md",sha256:digest,source_revision:digest};
  const position=(start:number,end:number)=>JSON.stringify({type:"text",start,end,location_status:"located",
     checksum:createHash("sha256").update(quote).digest("hex")});
  const raw={source_id:row.source_id,source_revision:digest,anchor_id:"new-raw",location_status:"located",position:position(start,start+length)};
  const stale={...raw,anchor_id:"stale-raw",position:position(0,1)};
  const workspace_id="b".repeat(32),restore_epoch="initial";
  const scoped={workspace_id,restore_epoch};
  const savedAt="2026-12-19T10:00:00Z";
  let stored:ReadingSnapshot={...scoped,revision:0,status:"no_place",place:null,locator:null,saved_at:null};
  let releaseReadback!:(value:ReadingSnapshot)=>void;
  const waitReadback=new Promise<ReadingSnapshot>(resolve=>{releaseReadback=resolve;});
  function ReadingScope({children}:{children:ReactNode}){
    const reading=useCoreReadingPlace()?.session;
    useLayoutEffect(()=>{reading?.setScope(scoped);},[reading]);
    return children;
  }
  const serve=bridge.call.getMockImplementation()!;
  bridge.call.mockImplementation(async(op,p)=>{
    if(op==="reading_place_read")return stored.revision===1?waitReadback:structuredClone(stored);
    if(op==="reading_place_write"){
      const body:ReadingWrite=p.body;
      expect(body).toEqual({...scoped,expected_revision:0,place:{kind:"source",source_id:row.source_id,source_revision:digest,anchor_id:raw.anchor_id}});
      stored={...scoped,revision:1,status:"resumable",place:body.place,saved_at:savedAt,
        locator:{type:"text",start,end:start+length,checksum:createHash("sha256").update(quote).digest("hex")}};
      return structuredClone(stored);
    }
    if(op==="source_get")return row;
    if(op==="source_original")return {source_id:row.source_id,name:row.original_name,media_type:"text/markdown",
      sha256:digest,content_base64:Buffer.from(text).toString("base64")};
    if(op==="anchors_list")return {anchors:[stale,
      {...raw,anchor_id:"wrong-source",source_id:"other",position:position(1,3)},
      {...raw,anchor_id:"old-rev",source_revision:"b".repeat(64),position:position(4,7)},
      {...raw,anchor_id:"transform",position:JSON.stringify({schema:"archeaxis.transform-text-selection/v1",
        type:"text",start:8,end:11,location_status:"located",checksum:digest})}]};
    if(op==="anchor_create")return raw;
    if(op==="anchor_resolve"){
      const a=p.anchor_id===raw.anchor_id?raw:stale;
      return {...a,status:a===raw?"CURRENT":"STALE",scope:"locator_provenance_only",current_source_revision:digest};
    }
    return serve(op,p);
  });
  const storageKey="aaos.reading-place.v1."+JSON.stringify([workspace_id,restore_epoch]);
  localStorage.removeItem(storageKey);
  vi.stubGlobal("__TAURI__",{core:{invoke:vi.fn()}});
  const session=new CoreWorkingStateSession({read:async()=>({schema:"archeaxis.ui-working-state/v1" as const,
    workspace_id,restore_epoch,state_revision:0,
    state:{drafts:{},opened_documents:[],active_document:null,page_id:"03",pending_original:null},
    draft_digests:{},pending_document_id:null,recovery_candidates:null,recovery_requires_confirmation:false}),
    write:vi.fn(),clearSaved:vi.fn(),recover:vi.fn()});
  await session.load();
  const ranges:Array<[number,number]>=[];
  simulateCitationLayout('pre[aria-label="并排原件正文"]',quote,"rendered",range=>{ranges.push([range.startOffset,range.endOffset]);});
  render(<CoreWorkingStateProvider session={session}><CoreReadingPlaceProvider><ReadingScope><CanonicalLibrarySpace purpose="reader"
    initialSourceTarget={{source_id:row.source_id,source_revision:digest,sha256:digest}}/></ReadingScope></CoreReadingPlaceProvider></CoreWorkingStateProvider>);
  const area=await screen.findByRole("region",{name:"原件文本范围引用"});
  const sourceTitle=screen.getByRole("heading",{name:`来源 ${row.original_name}`});
  const originalBody=screen.getByLabelText("并排原件正文");
  expect(sourceTitle.compareDocumentPosition(originalBody)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(originalBody.compareDocumentPosition(area)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  const selection=window.getSelection()!, range=document.createRange();
  range.setStart(originalBody.firstChild!,second);range.setEnd(originalBody.firstChild!,second+quote.length);
  selection.removeAllRanges();selection.addRange(range);fireEvent.mouseUp(originalBody);
  fireEvent.click(screen.getByRole("button",{name:"引用所选原文"}));
  expect(await screen.findByText(/所选原件字节范围已引用并解析；不表示内容已证实。/)).toBeVisible();
  fireEvent.click(screen.getByText(/已保存引文（/));
  const links=within(screen.getByRole("region",{name:"原件引用定位"}));
  expect(links.getAllByRole("button")).toHaveLength(2);
  const current=links.getByRole("button",{name:`定位 · 正文 · 字节 ${start}–${start+length}`});
  expect(current).toHaveAttribute("aria-pressed","false");
  expect(bridge.call).toHaveBeenCalledWith("anchor_create",{source_id:row.source_id,body:{revision:digest,
    position:JSON.stringify({type:"text",start,end:start+length}),checksum:createHash("sha256").update(quote).digest("hex")}});
  expect(localStorage.getItem(storageKey)).toBeNull();
  fireEvent.click(links.getByRole("button",{name:"定位 · 正文 · 字节 0–1"}));
  expect(await screen.findByRole("alert")).toHaveTextContent("引用定位未通过当前核验");
  expect(screen.queryByRole("button",{name:"保存阅读位置"})).toBeNull();
  fireEvent.click(current);
  expect(await screen.findByText("已定位原文。")).toBeVisible();
  expect(current).toHaveAttribute("aria-pressed","true");
  expect(ranges.length).toBeGreaterThan(0);
  expect(ranges.every(range=>range[0]===second&&range[1]===second+quote.length)).toBe(true);
  expect(localStorage.getItem(storageKey)).toBeNull();
  try {
    expect(bridge.call.mock.calls.filter(([op])=>op==="reading_place_write")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button",{name:"保存阅读位置"}));
    await waitFor(()=>expect(bridge.call.mock.calls.filter(([op])=>op==="reading_place_read")).toHaveLength(2));
    expect(screen.queryByText("已保存阅读位置，下次可从工作台继续。")).toBeNull();
    expect(screen.getByRole("button",{name:"保存阅读位置"})).toBeDisabled();
    await act(async()=>releaseReadback(structuredClone(stored)));
    expect(await screen.findByText("已保存阅读位置，下次可从工作台继续。")).toBeVisible();
    expect(localStorage.getItem(storageKey)).toBeNull();
    expect(bridge.call.mock.calls.filter(([op])=>op==="reading_place_write")).toHaveLength(1);
  }finally{localStorage.removeItem(storageKey);}
});
it.each(["fixed","ordinary"])("does not let a delayed %s lookup displace a later explicit selection",async mode=>{
  imported=true;
  let finish!:(row:unknown)=>void;
  const served=bridge.call.getMockImplementation()!;
  const other={...source,source_id:"old-pin"};
  bridge.call.mockImplementation(async(op,payload)=>op==="source_get"?new Promise(resolve=>{finish=resolve;}):served(op,payload));
  render(<ArchivedLibrarySpace initialSourceTarget={mode==="fixed"?{...fixedTarget,source_id:other.source_id}:other}/>);
  await waitFor(()=>expect(finish).toBeTypeOf("function"));
  fireEvent.click(await screen.findByRole("button",{name:source.original_name}));
  await screen.findByLabelText("原件正文");
  await act(async()=>finish(other));
  expect(bridge.call).not.toHaveBeenCalledWith("source_original",{source_id:other.source_id});
  expect(screen.getByLabelText("原件正文")).toHaveTextContent("原始导入内容");
});
it.each(["missing","conflict"])("rejects an ordinary target with %s metadata instead of switching revisions",async variant=>{
  const previous=bridge.call.getMockImplementation()!, next="b".repeat(64);
  bridge.call.mockImplementation(async(op,payload)=>{
    if(op==="sources_list")return {sources:variant==="missing"?[]:[{...source,source_revision:next,sha256:next}]};
    if(op==="source_get")return {...source,source_id:"wrong_id"};
    return previous(op,payload);
  });
  render(<CanonicalLibrarySpace purpose="reader" initialSourceTarget={source}/>);
  await screen.findByText(variant==="missing"?/固定版本不可用/:/所选原件版本未唯一核对/);
  expect(bridge.call.mock.calls.filter(([op])=>op==="source_get")).toHaveLength(variant==="missing"?1:0);
  expect(bridge.call.mock.calls.some(([op])=>op==="source_original"||op==="document_get")).toBe(false);
});
it("rereads the retained real library when a Dockview panel becomes visible after an outside import",async()=>{
  const open=vi.fn();
  function Journey({home=false}:{home?:boolean}){
    const [page,setPage]=useState<string>();
    return <DockWorkspace {...dockProps} spaceId={home?"workspace":"library"} uiPageId={page}
      onOpenPage={(id,keep,accepted)=>{open(id,keep,accepted);setPage(id);accepted?.();return true;}}/>;
  }
  const view=render(<Journey/>);
  await waitFor(()=>expect(bridge.call.mock.calls.some(([op])=>op==="sources_list")).toBe(true));
  const input=screen.getByLabelText("筛选已加载文档标题与来源");
  expect(input.closest(".space-view")).toHaveAttribute("data-space-page","02");
  view.rerender(<Journey home/>);await screen.findByText("SIMULATED 工作台");
  imported=true;
  view.rerender(<Journey/>);
  const original=await screen.findByRole("button",{name:/打开原件 WebDriver证据.txt/});
  expect(screen.getByLabelText("筛选已加载文档标题与来源")).toBe(input);
  fireEvent.click(original);
  expect(open).toHaveBeenCalledWith("03",false,expect.any(Function));
  await screen.findByRole("region",{name:"阅读与编辑文档视图"});
  await waitFor(()=>expect(bridge.call).toHaveBeenCalledWith("source_original",{source_id:source.source_id}));
});
it("rereads list metadata when a different importer announces a completed batch",async()=>{
  render(<ArchivedLibrarySpace/>);await waitFor(()=>expect(bridge.call.mock.calls.some(([op])=>op==="sources_list")).toBe(true));
  imported=true;act(()=>window.dispatchEvent(new Event("archeaxis-job-changed")));
  expect(await screen.findByRole("button",{name:"WebDriver证据.txt"})).toBeInTheDocument();
});
it("refreshes a closed and reopened retained panel without replacing its mounted content",async()=>{
  const view=render(<DockWorkspace {...dockProps}/>);const input=await screen.findByLabelText("筛选已加载文档标题与来源");
  fireEvent.click(screen.getByRole("button",{name:"关闭当前视图"}));imported=true;
  view.rerender(<DockWorkspace {...dockProps} spaceId="workspace"/>);await screen.findByText("SIMULATED 工作台");view.rerender(<DockWorkspace {...dockProps}/>);
  await screen.findByRole("button",{name:/打开原件 WebDriver证据.txt/});
  expect(screen.getByLabelText("筛选已加载文档标题与来源")).toBe(input);
  expect(input.closest(".space-view")).toHaveAttribute("data-space-page","02");
});
it("keeps the loaded lists on refresh failure and exposes an explicit retry",async()=>{
  imported=true;render(<ArchivedLibrarySpace/>);await screen.findByRole("button",{name:"WebDriver证据.txt"});
  bridge.call.mockRejectedValueOnce(new Error("temporary source list failure"));fireEvent.click(screen.getByRole("button",{name:"刷新资料列表"}));
  await screen.findByText(/资料列表刷新失败/);expect(screen.getByRole("button",{name:"WebDriver证据.txt"})).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:"刷新资料列表"}));await waitFor(()=>expect(screen.queryByText(/资料列表刷新失败/)).not.toBeInTheDocument());
  expect(screen.getByRole("button",{name:"WebDriver证据.txt"})).toBeInTheDocument();
});
it("ignores a delayed earlier list read after a newer activation snapshot",async()=>{
  let release!:(value:unknown)=>void;let first=true;
  bridge.call.mockImplementation(async(op:string)=>{if(op==="sources_list")return {sources:[]};if(first){first=false;return new Promise(resolve=>{release=resolve;});}return {documents:[documentRow("new snapshot")],next_cursor:null,snapshot_count:1};});
  const view=render(<ArchivedLibrarySpace activationRevision={1}/>);view.rerender(<ArchivedLibrarySpace activationRevision={2}/>);
  await screen.findByRole("button",{name:"new snapshot · 文档"});
  await act(async()=>release({documents:[documentRow("late old snapshot")],next_cursor:"old",snapshot_count:2}));
  expect(screen.queryByRole("button",{name:"late old snapshot · 文档"})).not.toBeInTheDocument();expect(screen.queryByRole("button",{name:"加载更多文档"})).not.toBeInTheDocument();
});
it("isolates old pagination results and finalizers from the refreshed snapshot",async()=>{
  let fresh=false,oldPage!:(value:unknown)=>void,newPage!:(value:unknown)=>void;
  bridge.call.mockImplementation(async(op:string,payload?:{cursor?:string})=>{
    if(op==="sources_list")return {sources:[]};
    if(payload?.cursor==="old")return new Promise(resolve=>{oldPage=resolve;});
    if(payload?.cursor==="new")return new Promise(resolve=>{newPage=resolve;});
    return {documents:[documentRow(fresh?"new first":"old first")],next_cursor:fresh?"new":"old",snapshot_count:fresh?3:2};
  });
  render(<ArchivedLibrarySpace/>);fireEvent.click(await screen.findByRole("button",{name:"加载更多文档"}));fresh=true;
  act(()=>window.dispatchEvent(new Event("archeaxis-job-changed")));await screen.findByRole("button",{name:"new first · 文档"});
  fireEvent.click(screen.getByRole("button",{name:"加载更多文档"}));
  await act(async()=>oldPage({documents:[documentRow("late old page")],next_cursor:null,snapshot_count:2}));
  expect(screen.getByRole("button",{name:"正在加载文档…"})).toBeDisabled();expect(screen.queryByRole("button",{name:"late old page · 文档"})).not.toBeInTheDocument();
  await act(async()=>newPage({documents:[documentRow("new second")],next_cursor:null,snapshot_count:3}));
  expect(screen.getByRole("button",{name:"new second · 文档"})).toBeInTheDocument();expect(screen.queryByRole("button",{name:"加载更多文档"})).not.toBeInTheDocument();
});

it("resolves a new source navigation target from a fresh snapshot only once",async()=>{
  const view=render(<ArchivedLibrarySpace activationRevision={1}/>);await waitFor(()=>expect(screen.getByRole("button",{name:"刷新资料列表"})).toBeEnabled());
  imported=true;const target={source_id:source.source_id,source_revision:hash,sha256:hash};
  view.rerender(<ArchivedLibrarySpace activationRevision={2} initialSourceTarget={target}/>);
  expect(await screen.findByLabelText("原件正文")).toHaveTextContent("原始导入内容");
  const reads=bridge.call.mock.calls.filter(([op])=>op==="source_original").length;
  act(()=>window.dispatchEvent(new Event("archeaxis-job-changed")));await waitFor(()=>expect(screen.getByRole("button",{name:"刷新资料列表"})).toBeEnabled());
  expect(bridge.call.mock.calls.filter(([op])=>op==="source_original")).toHaveLength(reads);
  expect(bridge.call.mock.calls.some(([op])=>op==="source_get")).toBe(false);
});

it("retries an unresolved source navigation after list failure without using old metadata",async()=>{
  const view=render(<ArchivedLibrarySpace/>);await waitFor(()=>expect(screen.getByRole("button",{name:"刷新资料列表"})).toBeEnabled());
  imported=true;bridge.call.mockRejectedValueOnce(new Error("source list unavailable"));
  view.rerender(<ArchivedLibrarySpace initialSourceTarget={{source_id:source.source_id,source_revision:hash,sha256:hash}}/>);
  await screen.findByText(/资料列表刷新失败/);expect(bridge.call.mock.calls.some(([op])=>op==="source_original")).toBe(false);
  fireEvent.click(screen.getByRole("button",{name:"刷新资料列表"}));expect(await screen.findByLabelText("原件正文")).toHaveTextContent("原始导入内容");
});
it("a manual source selection wins over a delayed navigation snapshot",async()=>{
  imported=true;const view=render(<ArchivedLibrarySpace/>);await screen.findByRole("button",{name:"WebDriver证据.txt"});
  const originalCall=bridge.call.getMockImplementation()!;let release!:(value:unknown)=>void;
  const other={...source,source_id:"later-source",original_name:"later.txt"};
  bridge.call.mockImplementation(async(op,payload)=>op==="sources_list"?new Promise(resolve=>{release=resolve;}):originalCall(op,payload));
  view.rerender(<ArchivedLibrarySpace initialSourceTarget={{source_id:other.source_id,source_revision:hash,sha256:hash}}/>);
  fireEvent.click(screen.getByRole("button",{name:"WebDriver证据.txt"}));await screen.findByLabelText("原件正文");
  await act(async()=>release({sources:[source,other]}));expect(bridge.call).not.toHaveBeenCalledWith("source_original",{source_id:other.source_id});
  expect(screen.getByLabelText("原件正文")).toHaveTextContent("原始导入内容");
});

it("retries a failed source read from the reader refresh control and consumes only success",async()=>{
  imported=true;let fail=true;const served=bridge.call.getMockImplementation()!;
  bridge.call.mockImplementation(async(op,payload)=>{if(op==="source_original"&&fail){fail=false;throw new Error("original temporarily unavailable");}return served(op,payload);});
  render(<CanonicalLibrarySpace purpose="reader" initialSourceTarget={{source_id:source.source_id,source_revision:hash,sha256:hash}}/>);
  await screen.findByText(/读取未完成/);expect(bridge.call.mock.calls.filter(([op])=>op==="source_original")).toHaveLength(1);
  fireEvent.click(screen.getByRole("button",{name:"刷新资料列表"}));expect(await screen.findByLabelText("并排原件正文")).toHaveTextContent("原始导入内容");
  fireEvent.click(screen.getByRole("button",{name:"刷新资料列表"}));await waitFor(()=>expect(screen.getByRole("button",{name:"刷新资料列表"})).toBeEnabled());
  expect(bridge.call.mock.calls.filter(([op])=>op==="source_original")).toHaveLength(2);
});
