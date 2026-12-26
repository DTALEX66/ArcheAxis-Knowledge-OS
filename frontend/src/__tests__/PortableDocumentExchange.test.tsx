import { webcrypto } from "node:crypto";
import { cleanup,fireEvent,render,screen,waitFor } from "@testing-library/react";
import { afterEach,beforeEach,expect,it,vi } from "vitest";
import { PortableDocumentExchange } from "../components/PortableDocumentExchange";
import { coreCommand } from "../api/core";
import { DiagnosticConsole } from "../components/DiagnosticConsole";
import { resetDiagnostics } from "../presentation/diagnostics";
import { downloadBytes } from "../presentation/exchangeProof";
vi.mock("../api/core",()=>({coreCommand:vi.fn()}));
vi.mock("../presentation/exchangeProof",()=>({downloadBytes:vi.fn(),sameValue:(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b)}));
const doc={document_id:"doc1",source_id:null,source_revision:null,title:"合成包",version:1,editor_json:{type:"doc",content:[]},text_projection:"",content_sha256:"a".repeat(64),blocks:[],revision_basis:null};
const bundle={schema:"archeaxis.document-package/v1",document:doc,objects:[],historical_anchors:[]};
function file() {const f=new File([JSON.stringify(bundle)],"synthetic.json",{type:"application/json"});Object.defineProperty(f,"text",{value:async()=>JSON.stringify(bundle)});return f;}
beforeEach(()=>{resetDiagnostics();vi.stubGlobal("crypto",webcrypto);vi.mocked(coreCommand).mockReset();});
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
it("sends the selected historical version and downloads its exact package", async () => {
  vi.mocked(coreCommand).mockResolvedValueOnce(bundle);
  render(<PortableDocumentExchange saved={doc} exportOnly />);
  fireEvent.click(screen.getByRole("button", { name: "下载第 1 版文档与媒体便携包" }));
  await waitFor(() => expect(downloadBytes).toHaveBeenCalledWith(
    JSON.stringify(bundle), "doc1-v1.aak-document.json", "application/json",
  ));
  expect(coreCommand).toHaveBeenCalledWith("document_package_export", { document_id: "doc1", version: 1 });
  expect(screen.queryByLabelText("选择本地文档包")).not.toBeInTheDocument();
});

it("SIMULATED requires file selection and explicit save; unknown failure reuses the frozen request",async()=>{
  let fail=true;vi.mocked(coreCommand).mockImplementation(async(op):Promise<any>=>{if(op==="document_package_import"){if(fail)throw new Error("unknown transport");return {schema:"archeaxis.document-package-import/v1",package_sha256:"b".repeat(64),document:doc,source_mapping:{},historical_anchors:[],anchor_registration:"NOT_EXECUTED",knowledge_admission:"NOT_EXECUTED"};}return doc;});
  render(<><PortableDocumentExchange saved={null}/><DiagnosticConsole/></>);
  expect(screen.getByRole("region",{name:"文档与附件导入导出"})).toBeInTheDocument();
  expect(screen.getByRole("heading",{name:"文档与附件导入导出"})).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("选择本地文档包"),{target:{files:[file()]}});
  await screen.findByText(/待保存：合成包/);expect(coreCommand).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"确认保存为新普通文档"}));
  fireEvent.click(await screen.findByRole("button",{name:"查看诊断：文档便携包错误详细信息"}));
  expect(screen.getByRole("region",{name:"诊断控制台"})).toHaveTextContent('"message": "unknown transport"');
  const first=vi.mocked(coreCommand).mock.calls[0][1];fail=false;
  fireEvent.click(screen.getByRole("button",{name:"检查结果并重试同一次导入"}));
  await screen.findByText(/已保存为新文档；尚未加入知识库，旧引用位置需要重新核对/);
  expect(vi.mocked(coreCommand).mock.calls[1][1]).toEqual(first);
  expect(vi.mocked(coreCommand).mock.calls.some(([op])=>op==="knowledge_review")).toBe(false);
});
it("SIMULATED reselecting the same package after remount retains its idempotency identity",async()=>{
  vi.mocked(coreCommand).mockRejectedValue(new Error("unknown"));
  const firstRender=render(<><PortableDocumentExchange saved={null}/><DiagnosticConsole/></>);
  fireEvent.change(screen.getByLabelText("选择本地文档包"),{target:{files:[file()]}});await screen.findByText(/待保存/);
  fireEvent.click(screen.getByRole("button",{name:"确认保存为新普通文档"}));
  fireEvent.click(await screen.findByRole("button",{name:"查看诊断：文档便携包错误详细信息"}));
  expect(screen.getByRole("region",{name:"诊断控制台"})).toHaveTextContent('"message": "unknown"');
  const first=vi.mocked(coreCommand).mock.calls[0][1];firstRender.unmount();
  render(<PortableDocumentExchange saved={null}/>);fireEvent.change(screen.getByLabelText("选择本地文档包"),{target:{files:[file()]}});await screen.findByText(/待保存/);
  fireEvent.click(screen.getByRole("button",{name:"确认保存为新普通文档"}));await waitFor(()=>expect(coreCommand).toHaveBeenCalledTimes(2));
  expect(vi.mocked(coreCommand).mock.calls[1][1]).toEqual(first);
});

it("SIMULATED accepts a scan-sized package above the former raw and JSON limits",async()=>{
  const value={...bundle,objects:[{source_id:"scan",sha256:"b".repeat(64),original_name:"scan.pdf",bytes:Array(4_564_915).fill(255)}]};
  const text=JSON.stringify(value);expect(text.length).toBeGreaterThan(16*1024*1024);
  const selected=new File([text],"scan.json",{type:"application/json"});Object.defineProperty(selected,"text",{value:async()=>text});
  render(<PortableDocumentExchange saved={null}/>);
  fireEvent.change(screen.getByLabelText("选择本地文档包"),{target:{files:[selected]}});
  await screen.findByText(/待保存：合成包/);expect(coreCommand).not.toHaveBeenCalled();
},15000);

it("SIMULATED refuses over-budget JSON before parsing and aggregate originals before saving",async()=>{
  const tooLarge=new File([],"large.json");const read=vi.fn();Object.defineProperties(tooLarge,{size:{value:40*1024*1024+1},text:{value:read}});
  render(<PortableDocumentExchange saved={null}/>);
  fireEvent.change(screen.getByLabelText("选择本地文档包"),{target:{files:[tooLarge]}});
  await screen.findByText("包超过 40 MiB 文本上限。");expect(read).not.toHaveBeenCalled();
  const object={source_id:"scan",sha256:"b".repeat(64),original_name:"scan.pdf",bytes:Array(4*1024*1024+1).fill(255)};
  const text=JSON.stringify({...bundle,objects:[object,{...object,source_id:"other"}]});
  const selected=new File([],"aggregate.json");Object.defineProperty(selected,"text",{value:async()=>text});
  fireEvent.change(screen.getByLabelText("选择本地文档包"),{target:{files:[selected]}});
  await screen.findByText("媒体和原件总字节超过 8 MiB 上限。");expect(coreCommand).not.toHaveBeenCalled();
},15000);

it("allows the fixed visual PPTX projection and embedded raster above the ordinary original byte budget", async () => {
  const source = { source_id: "pptx", sha256: "b".repeat(64) };
  const projection = { source_id: "projection", sha256: "c".repeat(64) };
  const raster = { source_id: "raster", sha256: "d".repeat(64) };
  const audio = { source_id: "audio", sha256: "e".repeat(64) };
  const value = {
    ...bundle,
    document: { ...doc, source_id: source.source_id, source_revision: source.sha256,
      title: "视觉 PPTX 课堂 · sample", editor_json: { type: "doc", content: [], attrs: {
        archeaxis_visual_pptx_course: { schema: "archeaxis.visual-pptx-course/v1", source, projection,
          profile: "embedded-media-and-charts/v1", images: [{ ...raster, media_type: "image/png" }],
          media: [{ ...audio, media_type: "audio/mpeg" }] },
      } } },
    objects: [
      { ...source, original_name: "sample.pptx", bytes: Array(8 * 1024 * 1024).fill(0) },
      { ...projection, original_name: "openmaic-pptx-visual.json", bytes: [123, 125] },
      { ...raster, original_name: "image.png", bytes: Array(512 * 1024).fill(0) },
      { ...audio, original_name: "audio.mp3", bytes: Array(512 * 1024).fill(0) },
    ],
  };
  const selected = new File([], "visual.json", { type: "application/json" });
  Object.defineProperty(selected, "text", { value: async () => JSON.stringify(value) });
  render(<PortableDocumentExchange saved={null}/>);
  fireEvent.change(screen.getByLabelText("选择本地文档包"), { target: { files: [selected] } });
  await screen.findByText(/待保存：视觉 PPTX 课堂 · sample/);
  expect(coreCommand).not.toHaveBeenCalled();
}, 15000);

it("keeps the real portable package actions in the shared business surface; size limits are an opt-in disclosure and selecting alone never writes",async()=>{
  render(<PortableDocumentExchange saved={doc}/>);
  const region=screen.getByRole("region",{name:"文档与附件导入导出"});
  expect(region).toHaveClass("exchange-card");
  const limits=screen.getByText("文档包大小与格式说明").closest("details")!;
  expect(limits).not.toHaveAttribute("open");
  expect(limits).toHaveTextContent(/8 MiB.*512 KiB.*1 MiB.*40 MiB/);
  expect(screen.getByRole("button",{name:"下载文档与媒体便携包"})).toBeEnabled();
  const chooser=screen.getByLabelText("选择本地文档包");expect(chooser).toHaveAttribute("type","file");expect(chooser).toBeEnabled();
  const save=screen.getByRole("button",{name:"确认保存为新普通文档"});expect(save).toBeDisabled();
  fireEvent.click(limits.querySelector("summary")!);expect(limits).toHaveAttribute("open");
  expect(coreCommand).not.toHaveBeenCalled();
  fireEvent.change(chooser,{target:{files:[file()]}});
  await screen.findByText(/待保存：合成包/);expect(save).toBeEnabled();expect(coreCommand).not.toHaveBeenCalled();
});
