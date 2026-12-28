import {createHash,webcrypto} from "node:crypto";
import {beforeEach,expect,it,vi} from "vitest";
import {fireEvent,render,screen,waitFor} from "@testing-library/react";
import {CanonicalLibrarySpace} from "../spaces/CanonicalLibrarySpace";
import {useState} from "react";
import type {SourceJourneyTarget} from "../presentation/sourceJourney";

const bridge=vi.hoisted(()=>({call:vi.fn()}));
vi.mock("../api/core",()=>({coreCommand:bridge.call}));
vi.mock("../components/JobContent",()=>({JobContent:()=>null}));
vi.mock("../components/FolderIngest",()=>({FolderIngest:()=>null}));
vi.mock("../components/ContainerMemberChain",()=>({ContainerMemberChain:()=>null}));
vi.mock("../components/PdfPageRecognition",()=>({PdfPageRecognition:()=> <section aria-label="已接通PDF页面识别"/>}));
vi.mock("../components/BackupPanel",()=>({BackupPanel:()=>null}));
vi.mock("../templates/TemplateWorkspace",()=>({TemplateLauncher:()=>null}));
vi.mock("../components/PdfReader",()=>({PdfReader:({bytes}:{bytes:Uint8Array})=><p>PDF字节 {bytes.length}</p>}));

// The bytes are authored fixtures; this tests verified-byte routing, not image decoding.
const fixtures=[
  {id:"scan-png",name:"scan.png",mime:"image/png",bytes:Buffer.from("authored PNG fixture")},
  {id:"scan-jpeg",name:"scan.jpeg",mime:"image/jpeg",bytes:Buffer.from("authored JPEG fixture")},
  {id:"scan-pdf",name:"scan.pdf",mime:"application/pdf",bytes:Buffer.from("%PDF authored fixture")},
].map(f=>({...f,sha:createHash("sha256").update(f.bytes).digest("hex")}));
const sources=fixtures.map(f=>({source_id:f.id,source_revision:f.sha,sha256:f.sha,original_name:f.name,imported_at:"2026-10-22"}));
const target=(index:number)=>({source_id:fixtures[index].id,source_revision:fixtures[index].sha,sha256:fixtures[index].sha});
beforeEach(()=>{
  vi.stubGlobal("crypto",webcrypto);bridge.call.mockReset();
  bridge.call.mockImplementation(async(op:string,p:Record<string,unknown>={})=>{
    if(op==="sources_list")return {sources};
    if(op==="documents_list")return {documents:[],next_cursor:null,snapshot_count:0};
    if(op==="anchors_list")return {anchors:[]};
    if(op==="source_original"){
      const f=fixtures.find(f=>f.id===p.source_id)!;
      return {source_id:f.id,name:f.name,sha256:f.sha,media_type:f.mime,content_base64:f.bytes.toString("base64")};
    }
    throw new Error(`Unexpected ${op}`);
  });
});

it.each(["direct reader","registered library to reader"] as const)("SYNTHETIC %s: shows the verified scan before creating a Document or executing OCR",async route=>{
  const open=vi.fn<(value:SourceJourneyTarget)=>void>();
  function RegisteredPageFlow(){
    const [selected,setSelected]=useState<SourceJourneyTarget>();
    return selected
      ? <CanonicalLibrarySpace purpose="reader" initialSourceTarget={selected}/>
      : <CanonicalLibrarySpace onReadSource={value=>{open(value);setSelected(value);return true;}}/>;
  }
  if(route==="direct reader")render(<CanonicalLibrarySpace purpose="reader" initialSourceTarget={target(0)}/>);
  else {
    render(<RegisteredPageFlow/>);
    expect(await screen.findByRole("region",{name:"知识库文档视图"})).toBeVisible();
    fireEvent.click(await screen.findByRole("button",{name:`打开原件 scan.png · ${fixtures[0].sha.slice(0,12)}`}));
    expect(open).toHaveBeenCalledExactlyOnceWith(target(0));
    expect(await screen.findByRole("region",{name:"阅读与编辑文档视图"})).toBeVisible();
  }
  expect(await screen.findByRole("img",{name:"原件 scan.png"})).toHaveAttribute("src",`data:image/png;base64,${fixtures[0].bytes.toString("base64")}`);
  expect(bridge.call.mock.calls.every(([op])=>["sources_list","documents_list","source_original","anchors_list"].includes(op))).toBe(true);
});

it("SYNTHETIC: replaces the preview with the selected source's verified bytes",async()=>{
  const view=render(<CanonicalLibrarySpace purpose="reader" initialSourceTarget={target(0)}/>);
  await screen.findByRole("img",{name:"原件 scan.png"});
  view.rerender(<CanonicalLibrarySpace purpose="reader" initialSourceTarget={target(1)}/>);
  expect(await screen.findByRole("img",{name:"原件 scan.jpeg"})).toHaveAttribute("src",`data:image/jpeg;base64,${fixtures[1].bytes.toString("base64")}`);
  expect(screen.queryByRole("img",{name:"原件 scan.png"})).toBeNull();
});

it("SYNTHETIC: routes an unlinked scanned PDF to the existing reader with its verified bytes",async()=>{
  render(<CanonicalLibrarySpace purpose="reader" initialSourceTarget={target(2)}/>);
  expect(await screen.findByText(`PDF字节 ${fixtures[2].bytes.length}`)).toBeVisible();
  expect(screen.getByRole("region",{name:"已接通PDF页面识别"})).toBeVisible();
});

it("SYNTHETIC: refuses a source whose returned bytes differ from its fingerprint",async()=>{
  const previous=bridge.call.getMockImplementation()!;
  bridge.call.mockImplementation(async(op:string,p:Record<string,unknown>={})=>op==="source_original"?{...await previous(op,p),content_base64:fixtures[1].bytes.toString("base64")}:previous(op,p));
  render(<CanonicalLibrarySpace purpose="reader" initialSourceTarget={target(0)}/>);
  await waitFor(()=>expect(screen.getByRole("alert")).toHaveTextContent("原件字节核验未完成"));
  expect(screen.queryByRole("img")).toBeNull();
});

it("SYNTHETIC: normal original reading retains verified bytes when references cannot be read, recovers without creating anything",async()=>{
  const previous=bridge.call.getMockImplementation()!;
  let failed=true;
  bridge.call.mockImplementation(async(op:string,p:Record<string,unknown>={})=>{
    if(op==="anchors_list"&&failed)throw new Error("synthetic references unavailable");
    return previous(op,p);
  });
  render(<CanonicalLibrarySpace purpose="reader" initialSourceTarget={target(0)}/>);
  expect(await screen.findByRole("img",{name:"原件 scan.png"})).toHaveAttribute("src",`data:image/png;base64,${fixtures[0].bytes.toString("base64")}`);
  expect(screen.getByText("已保存引用列表暂不可用；独立转换仍可选择，原引用不会被删除或自动迁移。")).toBeVisible();
  expect(screen.getByText("已保存引文（待核对）")).toBeVisible();
  expect(screen.queryByText("此来源尚无引用记录。")).toBeNull();
  failed=false;fireEvent.click(screen.getByRole("button",{name:"重新核对原件补充信息"}));
  await waitFor(()=>expect(screen.queryByText("已保存引文（待核对）")).toBeNull());
  expect(screen.getByText("已保存引文（0）")).toBeVisible();
  expect(bridge.call.mock.calls.every(([op])=>["sources_list","documents_list","source_original","anchors_list"].includes(op))).toBe(true);
});
it("SYNTHETIC: failed linked document read shows the exact original but prevents a duplicate source draft",async()=>{
  const previous=bridge.call.getMockImplementation()!;
  bridge.call.mockImplementation(async(op:string,p:Record<string,unknown>={})=>{
    if(op==="documents_list")return {documents:[{document_id:"linked",title:"已有笔记",version:1,content_sha256:"a".repeat(64),source_id:fixtures[0].id,source_revision:fixtures[0].sha}],next_cursor:null,snapshot_count:1};
    if(op==="document_get")throw new Error("synthetic linked document unavailable");
    return previous(op,p);
  });
  render(<CanonicalLibrarySpace purpose="reader" initialSourceTarget={target(0)}/>);
  expect(await screen.findByRole("img",{name:"原件 scan.png"})).toHaveAttribute("src",`data:image/png;base64,${fixtures[0].bytes.toString("base64")}`);
  expect(screen.getByText("关联草稿暂未核对；先重新核对，不能另建同源草稿。")).toBeVisible();
  expect(screen.getByRole("button",{name:"创建可编辑草稿"})).toBeDisabled();
  fireEvent.click(screen.getByRole("button",{name:"创建可编辑草稿"}));
  expect(bridge.call.mock.calls.some(([op])=>op==="document_create")).toBe(false);
});
