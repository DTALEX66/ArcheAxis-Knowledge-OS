import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createHash, webcrypto } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PdfReader } from "../components/PdfReader";

const core=vi.hoisted(()=>vi.fn());
const pdf=vi.hoisted(()=>({load:vi.fn(),page:vi.fn(),draw:vi.fn(),destroy:vi.fn()}));
vi.mock("../api/core",()=>({coreCommand:core}));
vi.mock("pdfjs-dist",()=>({GlobalWorkerOptions:{},getDocument:pdf.load}));
vi.mock("pdfjs-dist/build/pdf.worker.min.mjs?url",()=>({default:"local-worker.mjs"}));

beforeEach(()=>{
  vi.clearAllMocks();
  vi.stubGlobal("crypto",webcrypto);
  vi.spyOn(HTMLCanvasElement.prototype,"getContext")
    .mockReturnValue({drawImage:vi.fn()} as unknown as CanvasRenderingContext2D);
  pdf.page.mockResolvedValue({getViewport:()=>({width:612,height:792}),render:pdf.draw});
  pdf.draw.mockReturnValue({promise:Promise.resolve(),cancel:vi.fn()});
  pdf.load.mockReturnValue({promise:Promise.resolve({numPages:3,getPage:pdf.page}),destroy:pdf.destroy});
});
afterEach(()=>{
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("explicit PDF page navigation confirms only the actual completed draw",async()=>{
  let finish!:()=>void;
  pdf.draw.mockReturnValueOnce({promise:new Promise<void>(r=>{finish=r;}),cancel:vi.fn()});
  render(<PdfReader bytes={new Uint8Array([37,80,68,70])} page={2} onPageChange={vi.fn()} focusRequest={1}/>);
  await waitFor(()=>expect(pdf.draw).toHaveBeenCalledTimes(1));
  expect(screen.queryByText("已显示 PDF 第 2 页。")).not.toBeInTheDocument();
  expect(screen.getByLabelText("PDF 第 2 页")).not.toBeVisible();
  await act(async()=>finish());
  expect(await screen.findByText("已显示 PDF 第 2 页。")).toBeVisible();
  expect(screen.getByLabelText("PDF 第 2 页")).toBeVisible();
  expect(pdf.page.mock.calls).toEqual([[2]]);
  expect(screen.queryByText(/已定位原行/)).not.toBeInTheDocument();
});

it("explicit invalid PDF page never reports a displayed page or draws a substitute",async()=>{
  const change=vi.fn();
  render(<PdfReader bytes={new Uint8Array([37,80,68,70])} page={4} onPageChange={change} focusRequest={1}/>);
  expect(await screen.findByRole("alert")).toHaveTextContent("指定页码不在本版 PDF 中，未跳转到其他页。");
  expect(screen.queryByText(/已显示 PDF 第/)).not.toBeInTheDocument();
  expect(pdf.page).not.toHaveBeenCalled();
  expect(change).not.toHaveBeenCalled();
});

it("manual legacy PDF line handoff verifies the fixed anchor, requests only its page and closes pending feedback without writing",async()=>{
  // Use the actual P03 entry; only Core transport and PDF.js drawing are synthetic.
  const {CanonicalLibrarySpace}=await import("../spaces/CanonicalLibrarySpace");
  const data=Buffer.from("%PDF-1.7\nfixture");
  const sha256=createHash("sha256").update(data).digest("hex");
  const pin={source_id:"src_legacy_line",source_revision:sha256,sha256};
  const source={...pin,original_name:"固定行.pdf",imported_at:"2026-10-05"};
  const position=JSON.stringify({type:"pdf_line",kind:"line",path:["page-2","line-3"],job_id:"job_pdf",attempt:1,
    char_start:0,char_end:1,result_sha256:"a".repeat(64),checksum:"b".repeat(64),location_status:"located"});
  const anchor={...pin,anchor_id:"anchor_line",position,location_status:"located"};
  core.mockImplementation(async(op:string)=>{
    switch(op){
      case "sources_list":return {sources:[source]};
      case "documents_list":return {documents:[]};
      case "source_get":return source;
      case "source_original":return {...pin,media_type:"application/pdf",name:source.original_name,content_base64:data.toString("base64")};
      case "anchors_list":return {anchors:[anchor]};
      case "anchor_resolve":return {...anchor,status:"CURRENT",source_revision:sha256,current_source_revision:sha256,scope:"locator_provenance_only"};
      case "reading_place_read":return {...pin,page_count:3};
      default:throw Error(op);
    }
  });
  let finish!:()=>void;
  pdf.page.mockImplementation(async(p:number)=>({getViewport:()=>({width:612,height:792}),render:p===2?()=>({promise:new Promise<void>(r=>{finish=r;}),cancel:vi.fn()}):pdf.draw}));
  render(<CanonicalLibrarySpace purpose="reader" initialSourceTarget={{...pin,resume:{anchor_id:anchor.anchor_id,position}}}/>);
  const summary=await screen.findByText("引文已核对 · 目标第 2 页（仅页码）");
  const detail=screen.getByText("已核对原件与原引文；已请求固定 PDF 第 2 页，阅读器将单独核对页码并绘制。不定位行，原引文保留。");
  expect(summary).toBeVisible();expect(summary).toHaveAttribute("role","status");
  expect(summary.closest("summary")).not.toBeNull();expect(detail).not.toBeVisible();
  expect(screen.queryByText("已显示 PDF 第 2 页。")).not.toBeInTheDocument();
  await waitFor(()=>expect(finish).toBeTypeOf("function"));
  await act(async()=>finish());
  expect(await screen.findByText("已显示 PDF 第 2 页。")).toBeVisible();expect(detail).not.toBeVisible();
  fireEvent.click(summary);expect(detail).toBeVisible();
  fireEvent.click(summary);expect(detail).not.toBeVisible();
  expect(screen.queryByText("原件已打开，正在核对位置…")).not.toBeInTheDocument();
  expect(pdf.page.mock.calls.some(([p])=>p===2)).toBe(true);
  expect(core.mock.calls.some(([op])=>op==="reading_place_write"||op==="anchor_create")).toBe(false);
});
