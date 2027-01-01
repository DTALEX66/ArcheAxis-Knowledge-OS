import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { cleanup,render,renderHook,screen,waitFor,fireEvent,act } from "@testing-library/react";
import { resetDiagnostics, useDiagnostics } from "../presentation/diagnostics";
import { webcrypto } from "node:crypto";
import { useLayoutEffect, useRef } from "react";
import type { ObjectReference } from "../api/generated/research-contract";
import { PinnedReferencePanel } from "../components/PinnedReferencePanel";
const bridge=vi.hoisted(()=>({call:vi.fn()}));
vi.mock("../api/core",()=>({coreCommand:bridge.call}));
beforeEach(()=>{resetDiagnostics();bridge.call.mockReset();vi.stubGlobal("crypto",webcrypto);});
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
const doc={document_id:"doc_original",version:1,title:"原文 v1",source_id:"source_original",source_revision:"a".repeat(64),content_sha256:"b".repeat(64),text_projection:"原版本全文",editor_json:{type:"doc",content:[]},blocks:[{block_id:"evidence",text_projection:"固定依据块"}]};
it.each([undefined,409])("keeps raw pinned read failure in explicit details and never substitutes another version (%s)",async status=>{
 const error=Object.assign(new Error("FIXED_READ_FAILED /workspace/document"),status?{status}:{});bridge.call.mockRejectedValue(error);
 const diagnostics=renderHook(useDiagnostics);render(<PinnedReferencePanel reference={{kind:"document",document_id:"doc_original",version:1}} onClose={()=>{}}/>);
 const alert=await screen.findByRole("alert");expect(alert).not.toHaveTextContent(error.message);if(status)expect(alert).toHaveTextContent("冲突");
 expect(screen.queryByText("原版本全文")).not.toBeInTheDocument();expect(bridge.call).toHaveBeenCalledTimes(1);expect(bridge.call).toHaveBeenCalledWith("document_version",{document_id:"doc_original",version:1});
 fireEvent.click(screen.getByRole("button",{name:"查看诊断：引用读取错误详细信息"}));expect(diagnostics.result.current[0].payload).toMatchObject({message:"FIXED_READ_FAILED [本地路径]",...(status?{status}:{})});expect(bridge.call).toHaveBeenCalledTimes(1);
});
it("does not mistake a structured conflict for a local original-identity error with the same message",async()=>{
 const error=Object.assign(new Error("原件身份或 SHA 与引用不符。"),{status:409,code:"conflict"});bridge.call.mockRejectedValue(error);
 const diagnostics=renderHook(useDiagnostics);render(<PinnedReferencePanel reference={{kind:"document",document_id:"doc_original",version:1}} onClose={()=>{}}/>);
 const alert=await screen.findByRole("alert");expect(alert).toHaveTextContent("冲突：对象版本已变化");expect(alert).not.toHaveTextContent("原件与引用不一致");expect(alert).not.toHaveTextContent("SHA");
 expect(bridge.call).toHaveBeenCalledTimes(1);expect(bridge.call).toHaveBeenCalledWith("document_version",{document_id:"doc_original",version:1});expect(screen.queryByText("原版本全文")).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole("button",{name:"查看诊断：引用读取错误详细信息"}));expect(diagnostics.result.current[0].payload).toMatchObject({status:409,code:"conflict",message:error.message});expect(bridge.call).toHaveBeenCalledTimes(1);
});
it("refuses a fixed-version read whose SHA differs from the global search observation",async()=>{
 bridge.call.mockResolvedValue(doc);render(<PinnedReferencePanel reference={{kind:"document",document_id:"doc_original",version:1}} expectedDocumentSha={"c".repeat(64)} onClose={()=>{}}/>);
 expect(await screen.findByRole("alert")).toHaveTextContent("指纹与搜索观察不一致");
 expect(screen.queryByText("原版本全文")).not.toBeInTheDocument();
 expect(bridge.call.mock.calls.every(call=>call[0]==="document_version")).toBe(true);
});
it("reads exact historical block and forwards source identity without changing version",async()=>{
 bridge.call.mockResolvedValue(doc);const jump=vi.fn();render(<PinnedReferencePanel reference={{kind:"document",document_id:"doc_original",version:1,block_id:"evidence"}} onClose={()=>{}} onOpenReference={jump}/>);
 await screen.findByText("固定依据块");expect(bridge.call).toHaveBeenCalledWith("document_version",{document_id:"doc_original",version:1});expect(screen.queryByText("原版本全文")).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole("button",{name:"读取此版本的来源原件"}));expect(jump).toHaveBeenCalledWith({kind:"source",source_id:"source_original",sha256:"a".repeat(64)});
});
it.each([false,true])("positions a loaded fixed block only in the standalone panel (embedded: %s)",async embedded=>{
 const descriptor=Object.getOwnPropertyDescriptor(HTMLElement.prototype,"scrollIntoView");
 const scroll=vi.fn(function(this:HTMLElement,_options:ScrollIntoViewOptions){ return this; });
 Object.defineProperty(HTMLElement.prototype,"scrollIntoView",{configurable:true,value:scroll});
 try {
  let finish!:(value:typeof doc)=>void;
  bridge.call.mockReturnValue(new Promise(resolve=>{finish=resolve;}));
  render(<PinnedReferencePanel reference={{kind:"document",document_id:"doc_original",version:1,block_id:"evidence"}} embedded={embedded} onClose={()=>{}}/>);
  const panel=screen.getByRole("complementary");
  if (!embedded) expect(panel).toHaveFocus();
  expect(screen.queryByText("固定依据块")).not.toBeInTheDocument();
  await act(async()=>{finish(doc);});
  const block=screen.getByText("固定依据块");
  if (embedded) {
   expect(scroll).not.toHaveBeenCalled();
  } else {
   expect(scroll.mock.instances.at(-1)).toBe(block);
   expect(scroll).toHaveBeenLastCalledWith({block:"start",inline:"nearest",behavior:"instant"});
   expect(panel).toHaveFocus();
  }
 } finally {
  if (descriptor) Object.defineProperty(HTMLElement.prototype,"scrollIntoView",descriptor);
  else Reflect.deleteProperty(HTMLElement.prototype,"scrollIntoView");
 }
});
it("wrong version and missing block remain errors without fallback to current",async()=>{
 bridge.call.mockResolvedValue({...doc,version:2});const rendered=render(<PinnedReferencePanel reference={{kind:"document",document_id:"doc_original",version:1}} onClose={()=>{}}/>);await screen.findByRole("alert");expect(bridge.call.mock.calls.every(c=>c[0]==="document_version")).toBe(true);
 bridge.call.mockResolvedValue(doc);rendered.rerender(<PinnedReferencePanel reference={{kind:"document",document_id:"doc_original",version:1,block_id:"absent"}} onClose={()=>{}}/>);expect(await screen.findByRole("alert")).toHaveTextContent("没有引用的块");expect(screen.queryByText("原版本全文")).not.toBeInTheDocument();
});
it("verifies actual original bytes and renders HTML only as inert text",async()=>{
 const text="<script>unsafe()</script>";const bytes=new TextEncoder().encode(text);const hash=Array.from(new Uint8Array(await webcrypto.subtle.digest("SHA-256",bytes))).map(x=>x.toString(16).padStart(2,"0")).join("");
 bridge.call.mockResolvedValue({source_id:"source_html",sha256:hash,name:"source.html",media_type:"text/html",content_base64:btoa(text)});
 render(<PinnedReferencePanel reference={{kind:"source",source_id:"source_html",sha256:hash}} onClose={()=>{}}/>);expect(await screen.findByText(text)).toBeInTheDocument();expect(document.querySelector("script")).toBeNull();
});
it("tampered source bytes are not displayed",async()=>{
 bridge.call.mockResolvedValue({source_id:"source_bad",sha256:"a".repeat(64),name:"source.txt",media_type:"text/plain",content_base64:btoa("tampered")});
 render(<PinnedReferencePanel reference={{kind:"source",source_id:"source_bad",sha256:"a".repeat(64)}} onClose={()=>{}}/>);expect(await screen.findByRole("alert")).toHaveTextContent("字节校验失败");expect(screen.queryByText("tampered")).not.toBeInTheDocument();
});
it("opens any audio or video original in the media reader instead of a missing-format notice",async()=>{
 const text="flac fixture";const bytes=new TextEncoder().encode(text);const hash=Array.from(new Uint8Array(await webcrypto.subtle.digest("SHA-256",bytes))).map(x=>x.toString(16).padStart(2,"0")).join("");
 const create=vi.fn((_blob:Blob)=> "blob:flac");vi.stubGlobal("URL",{createObjectURL:create,revokeObjectURL:vi.fn()});
 bridge.call.mockResolvedValue({source_id:"source_flac",sha256:hash,name:"talk.flac",media_type:"audio/flac",content_base64:btoa(text)});
 render(<PinnedReferencePanel reference={{kind:"source",source_id:"source_flac",sha256:hash}} onClose={()=>{}}/>);
 expect(await screen.findByLabelText("音频原件")).toBeInTheDocument();
 expect(create.mock.calls[0][0].type).toBe("audio/flac");
 expect(screen.queryByText(/此格式暂无内嵌阅读器/)).not.toBeInTheDocument();
});
it("late reads cannot replace a newly selected pinned object",async()=>{
 let resolve:(value:unknown)=>void=()=>{};bridge.call.mockImplementation((_:string,p:{document_id?:string;knowledge_id?:string})=>p.document_id?new Promise(r=>{resolve=r}):Promise.resolve({knowledge_id:"knowledge_now",body:"当前知识",version:"v1",status:"candidate",source_id:null,anchor_id:null}));
 const rendered=render(<PinnedReferencePanel reference={{kind:"document",document_id:"doc_original",version:1}} onClose={()=>{}}/>);rendered.rerender(<PinnedReferencePanel reference={{kind:"knowledge",knowledge_id:"knowledge_now"}} onClose={()=>{}}/>);await screen.findByText("当前知识");await act(async()=>{resolve(doc);});await waitFor(()=>expect(screen.queryByText("原文 v1 · v1")).not.toBeInTheDocument());
});

it("uses the finite bridge id payload to open a pinned knowledge reference",async()=>{
 bridge.call.mockImplementation((operation:string,payload:Record<string,unknown>)=>{
  if(Object.keys(payload).length!==1||payload.id!=="knowledge_fixed")throw new Error("CORE_COMMAND_ID_REQUIRED");
  if(operation==="knowledge_qualification")return Promise.resolve({
    knowledge_id:"knowledge_fixed",exists:true,status:"candidate",currentness:"current",active:true,
    superseded_by:null,successor_count:0,valid_to:null,
  });
  if(operation!=="knowledge_get")throw new Error("UNEXPECTED_OPERATION");
  return Promise.resolve({knowledge_id:"knowledge_fixed",body:"固定知识正文",version:"revision_1",status:"candidate",source_id:null,anchor_id:null});
 });
 render(<PinnedReferencePanel reference={{kind:"knowledge",knowledge_id:"knowledge_fixed"}} onClose={()=>{}}/>);
 expect(await screen.findByText("固定知识正文")).toBeInTheDocument();
 expect(bridge.call).toHaveBeenCalledTimes(2);
 expect(bridge.call).toHaveBeenCalledWith("knowledge_get",{id:"knowledge_fixed"});
 expect(bridge.call).toHaveBeenCalledWith("knowledge_qualification",{id:"knowledge_fixed"});
 expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("reads verified subtitle bytes as inert text and preserves repeated cues",async()=>{
 const text="1\n00:00:01,000 --> 00:00:02,000\n<b>same</b>\n\n2\n00:00:26,000 --> 00:00:27,000\n<b>same</b>";
 const hash=Array.from(new Uint8Array(await webcrypto.subtle.digest("SHA-256",new TextEncoder().encode(text)))).map(x=>x.toString(16).padStart(2,"0")).join("");
 bridge.call.mockResolvedValue({source_id:"source_srt",sha256:hash,name:"cue.srt",media_type:"application/x-subrip",content_base64:btoa(text)});
 const {container}=render(<PinnedReferencePanel reference={{kind:"source",source_id:"source_srt",sha256:hash}} onClose={()=>{}}/>);
 expect((await screen.findByText(/00:00:26,000/)).textContent).toBe(text);
 expect(container.querySelector("pre b")).toBeNull();
});

it.each(["source_revision","anchor_id","source_id"])("rejects an anchor with mismatched %s without losing the knowledge or substituting recent files",async field=>{
 const id="source_bound", rev="a".repeat(64), open=vi.fn();
 bridge.call.mockImplementation(async (op:string)=>{
  if(op==="knowledge_get")return {knowledge_id:"knowledge_fixed",body:"固定知识正文",version:"revision_1",status:"candidate",source_id:id,anchor_id:"anchor_3"};
  if(op==="knowledge_qualification")return {knowledge_id:"knowledge_fixed",exists:true,status:"candidate",currentness:"current",active:true,superseded_by:null,successor_count:0,valid_to:null};
  if(op==="source_get")return {source_id:id,source_revision:rev,sha256:rev};
  if(op==="anchor_resolve")return {status:"CURRENT",scope:"locator_provenance_only",source_id:id,source_revision:rev,current_source_revision:rev,anchor_id:"anchor_3",position:"{}",[field]:"b".repeat(64)};
  throw Error("unexpected operation "+op);
 });
 render(<PinnedReferencePanel reference={{kind:"knowledge",knowledge_id:"knowledge_fixed"}} learningBack="返回" onClose={()=>{}} onOpenReference={open}/>);
 fireEvent.click(await screen.findByRole("button",{name:"定位提取正文引文"}));
 await screen.findByText(/来源暂时无法读取/);
 expect(screen.getByText("固定知识正文")).toBeVisible();
 expect(bridge.call).toHaveBeenCalledWith("source_get",{source_id:id});
 expect(bridge.call.mock.calls.map(([op])=>op)).toEqual(["knowledge_get","knowledge_qualification","source_get","anchor_resolve"]);
 expect(open).not.toHaveBeenCalled();
});

/** Sample the actual committed React DOM before passive cleanup effects run. */
function FrameProbe({reference,onFrame,expectedDocumentSha,embedded}:{reference:ObjectReference;onFrame:(frame:string)=>void;expectedDocumentSha?:string;embedded?:boolean}){
 const root=useRef<HTMLDivElement>(null);
 useLayoutEffect(()=>{onFrame(root.current?.textContent??"");},[reference,expectedDocumentSha,embedded]);
 return <div ref={root}><PinnedReferencePanel reference={reference} expectedDocumentSha={expectedDocumentSha} embedded={embedded} onClose={()=>{}}/></div>;
}
async function pinnedTextFixture(source_id:string,text:string){
 const bytes=new TextEncoder().encode(text);
 const sha256=Array.from(new Uint8Array(await webcrypto.subtle.digest("SHA-256",bytes))).map(x=>x.toString(16).padStart(2,"0")).join("");
 return {source_id,sha256,name:source_id+".txt",media_type:"text/plain",content_base64:btoa(text)};
}
it("never commits the prior verified original under a new pinned reference, even before passive effects",async()=>{
 const a=await pinnedTextFixture("source_a","OLD ORIGINAL A");
 const b=await pinnedTextFixture("source_b","NEW ORIGINAL B");
 let resolveB!:(value:typeof b)=>void;
 bridge.call.mockImplementation((op:string,p:Record<string,unknown>)=>{
  if(op!=="source_original")throw Error("unexpected "+op);
  return p.source_id===a.source_id?Promise.resolve(a):new Promise(resolve=>{resolveB=resolve;});
 });
 const frames:string[]=[];const record=(frame:string)=>frames.push(frame);
 const view=render(<FrameProbe reference={{kind:"source",source_id:a.source_id,sha256:a.sha256}} onFrame={record}/>);
 await screen.findByText("OLD ORIGINAL A");frames.length=0;
 view.rerender(<FrameProbe reference={{kind:"source",source_id:b.source_id,sha256:b.sha256}} onFrame={record}/>);
 expect(frames).toHaveLength(1);
 expect(frames[0]).not.toContain("OLD ORIGINAL A");expect(frames[0]).toContain("正在读取固定引用");
 await act(async()=>resolveB(b));expect(await screen.findByText("NEW ORIGINAL B")).toBeInTheDocument();
 expect(screen.queryByText("OLD ORIGINAL A")).not.toBeInTheDocument();
});
it("never commits the preceding knowledge, its qualification or source action under a new pin",async()=>{
 const b=await pinnedTextFixture("source_after","NEW SOURCE AFTER KNOWLEDGE");
 let resolveB!:(value:typeof b)=>void;
 bridge.call.mockImplementation((op:string,p:Record<string,unknown>)=>{
  if(op==="knowledge_get")return Promise.resolve({knowledge_id:"knowledge_a",body:"OLD KNOWLEDGE A",version:"v1",status:"candidate",source_id:"source_bound",anchor_id:null});
  if(op==="knowledge_qualification")return Promise.resolve({knowledge_id:"knowledge_a",exists:true,status:"candidate",currentness:"current",active:true,superseded_by:null,successor_count:0,valid_to:null});
  if(op==="source_original"&&p.source_id===b.source_id)return new Promise(resolve=>{resolveB=resolve;});
  throw Error("unexpected operation");
 });
 const frames:string[]=[];const record=(frame:string)=>frames.push(frame);
 const view=render(<FrameProbe reference={{kind:"knowledge",knowledge_id:"knowledge_a"}} onFrame={record}/>);
 await screen.findByText("OLD KNOWLEDGE A");await screen.findByText("读取知识绑定的来源原件");frames.length=0;
 view.rerender(<FrameProbe reference={{kind:"source",source_id:b.source_id,sha256:b.sha256}} onFrame={record}/>);
 expect(frames).toHaveLength(1);expect(frames[0]).not.toContain("OLD KNOWLEDGE A");
 expect(frames[0]).not.toContain("读取知识绑定的来源原件");expect(frames[0]).toContain("正在读取固定引用");
 await act(async()=>resolveB(b));expect(await screen.findByText("NEW SOURCE AFTER KNOWLEDGE")).toBeInTheDocument();
});
it("retains the same fixed original and native player when only reference field order and callbacks change",async()=>{
 const src={...(await pinnedTextFixture("media_fixed","synthetic audio blob fixture")),media_type:"audio/wav",name:"source.wav"};
 const create=vi.fn(()=> "blob:fixed-audio"),revoke=vi.fn();
 vi.stubGlobal("URL",{createObjectURL:create,revokeObjectURL:revoke});
 bridge.call.mockResolvedValue(src);
 const view=render(<PinnedReferencePanel reference={{kind:"source",source_id:src.source_id,sha256:src.sha256}} onClose={()=>{}}/>);
 const player=await screen.findByLabelText("音频原件") as HTMLAudioElement;
 await waitFor(()=>expect(create).toHaveBeenCalledTimes(1));player.currentTime=1;
 view.rerender(<PinnedReferencePanel reference={{sha256:src.sha256,source_id:src.source_id,kind:"source"}} onClose={vi.fn()}/>);
 await act(async()=>{});
 expect(screen.getByLabelText("音频原件")).toBe(player);expect(player.currentTime).toBe(1);
 expect(bridge.call).toHaveBeenCalledTimes(1);expect(create).toHaveBeenCalledTimes(1);expect(revoke).not.toHaveBeenCalled();
 view.unmount();expect(revoke).toHaveBeenCalledWith("blob:fixed-audio");
});
it("does not expose a preceding pin's error or diagnostics during the new commit",async()=>{
 const b=await pinnedTextFixture("new_safe","NEW SAFE TEXT");let resolveB!:(value:typeof b)=>void;
 bridge.call.mockRejectedValueOnce(new Error("prior raw failure"));
 const frames:string[]=[];const record=(frame:string)=>frames.push(frame);
 const view=render(<FrameProbe reference={{kind:"document",document_id:"prior",version:1}} onFrame={record}/>);
 await screen.findByRole("alert");bridge.call.mockImplementationOnce(()=>new Promise(resolve=>{resolveB=resolve;}));frames.length=0;
 view.rerender(<FrameProbe reference={{kind:"source",source_id:b.source_id,sha256:b.sha256}} onFrame={record}/>);
 expect(frames).toHaveLength(1);expect(frames[0]).not.toContain("引用暂时无法读取");
 expect(frames[0]).not.toContain("引用读取错误详细信息");expect(frames[0]).toContain("正在读取固定引用");
 await act(async()=>resolveB(b));expect(await screen.findByText("NEW SAFE TEXT")).toBeInTheDocument();
});

it("continues from a verified paragraph in the same version without changing the pin or granting embedded access",async()=>{
  const blocks=Array.from({length:30},(_,index)=>({kind:"paragraph",block_id:"b"+index,text_projection:"第"+(index+1)+"段正文"}));
  bridge.call.mockResolvedValue({...doc,blocks});
  const props={reference:{kind:"document",document_id:"doc_original",version:1,block_id:"b3"} as const,
    expectedDocumentSha:doc.content_sha256,onClose:vi.fn()};
  const view=render(<PinnedReferencePanel {...props}/>);
  expect(await screen.findByText("引用片段 · 第 4 段")).toBeVisible();
  expect(screen.getByText("第4段正文")).toBeVisible();
  expect(screen.queryByText("第3段正文")).toBeNull();
  fireEvent.click(screen.getByText("继续阅读此版本"));
  expect(screen.getByText("第5段正文")).toBeVisible();
  expect(screen.queryByText("第30段正文")).toBeNull();
  fireEvent.click(screen.getByText("显示更多正文"));
  expect(screen.getByText("第30段正文")).toBeVisible();
  expect(bridge.call.mock.calls).toEqual([["document_version",{document_id:"doc_original",version:1}]]);
  view.rerender(<PinnedReferencePanel {...props} embedded/>);
  expect(await screen.findByText("第4段正文")).toBeVisible();
  expect(screen.queryByText("继续阅读此版本")).toBeNull();
  expect(screen.queryByText("第5段正文")).toBeNull();
});
