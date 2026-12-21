import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { cleanup,render,renderHook,screen,waitFor,fireEvent,act } from "@testing-library/react";
import { resetDiagnostics, useDiagnostics } from "../presentation/diagnostics";
import { webcrypto } from "node:crypto";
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
